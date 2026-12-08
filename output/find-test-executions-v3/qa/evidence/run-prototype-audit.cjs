#!/usr/bin/env node
'use strict';
/**
 * Independent QA Read-Only Audit Script for V3 Prototype Logic
 * Loads output/find-test-executions-v3/prototype/{shared-data,shared-i18n,shared-engine}.js
 * inside an isolated Node vm context (zero production files touched).
 * Writes structured JSON report to output/find-test-executions-v3/qa/evidence/prototype-engine-audit.json
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO_ROOT = '/Users/nick/Documents/rp-portfolio-discovery';
const PROTO_DIR = path.join(REPO_ROOT, 'output/find-test-executions-v3/prototype');
const OUT_FILE = path.join(REPO_ROOT, 'output/find-test-executions-v3/qa/evidence/prototype-engine-audit.json');

// Create isolated vm sandbox with minimal browser window global
const sandbox = {
  console,
  Date,
  Math,
  Number,
  String,
  Boolean,
  Array,
  Object,
  RegExp,
  Intl,
  URLSearchParams,
  encodeURIComponent,
  decodeURIComponent,
  isNaN,
  setTimeout,
  clearTimeout,
  setInterval,
  clearInterval,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

for (const file of ['shared-data.js', 'shared-i18n.js', 'shared-engine.js']) {
  const code = fs.readFileSync(path.join(PROTO_DIR, file), 'utf8');
  vm.runInContext(code, sandbox, { filename: file });
}

const DATA = sandbox.FTE_V3_DATA;
const I18N = sandbox.FTE_V3_I18N;
const V3 = sandbox.FTE_V3;

// Also inspect raw DICT inside shared-i18n.js by checking key parity safely
const i18nSrc = fs.readFileSync(path.join(PROTO_DIR, 'shared-i18n.js'), 'utf8');
const i18nInspectCtx = { window: {} };
vm.runInNewContext(
  i18nSrc.replace('global.FTE_V3_I18N = {', 'global.FTE_V3_I18N = { _DICT: DICT,'),
  i18nInspectCtx,
  { filename: 'shared-i18n.inspect.js' }
);
const DICT = i18nInspectCtx.window.FTE_V3_I18N._DICT;

const results = [];
function check(id, group, contractRef, description, fn) {
  try {
    const r = fn();
    results.push({
      id,
      group,
      contractRef,
      description,
      status: r.pass ? 'PASS' : 'DIVERGENCE_OR_FAIL',
      observed: r.observed,
      expectedByContract: r.expected,
      note: r.pass ? (r.passNote || null) : (r.note || null),
    });
  } catch (err) {
    results.push({
      id,
      group,
      contractRef,
      description,
      status: 'ERROR',
      observed: String(err && err.stack ? err.stack : err),
      expectedByContract: null,
      note: 'Unexpected exception during audit check',
    });
  }
}

// =========================================================================
// 1. Dataset Integrity & Simulated Capacities
// =========================================================================
check('AUD-01', 'dataset', 'V3_DESIGN_EXPLORATION §7', 'clearing simulated launch & leaf counts match documented values', () => {
  const p = DATA.projects.clearing;
  const pass = p.launches.length === 28 && p.items.length === 324;
  return {
    pass,
    observed: { launches: p.launches.length, items: p.items.length },
    expected: { launches: 28, items: 324 },
  };
});

check('AUD-02', 'dataset', 'V3_DESIGN_EXPLORATION §7', 'payments-api simulated launch & leaf counts match documented values', () => {
  const p = DATA.projects['payments-api'];
  const pass = p.launches.length === 23 && p.items.length === 154;
  return {
    pass,
    observed: { launches: p.launches.length, items: p.items.length },
    expected: { launches: 23, items: 154 },
  };
});

check('AUD-03', 'dataset', 'Handoff L24 / BACKEND_CONTRACT §1.1', 'payments-api contains zero clearing-specific domain terms', () => {
  const p = DATA.projects['payments-api'];
  const blob = JSON.stringify({
    launches: p.launches.map((l) => [l.name, l.attrs]),
    items: p.items.map((i) => [i.name, i.itemAttrs, i.suitePath, i.testCaseId]),
    lSug: p.launchTagSuggestions,
    cSug: p.caseTagSuggestions,
  }).toLowerCase();
  const forbidden = ['clearing', 'margin', 'cycle_id', 'instrument_type', 'novation', 'settlement', 'collateral', 'simm', 'hkex'];
  const hits = forbidden.filter((w) => blob.includes(w));
  return {
    pass: hits.length === 0,
    observed: { hits },
    expected: { hits: [] },
  };
});

check('AUD-04', 'dataset', 'BACKEND_CONTRACT §7.1', 'Every simulated item satisfies leaf predicate & unique (project, launchId, itemId)', () => {
  const seen = new Set();
  const dups = [];
  const badLeaf = [];
  for (const pk of DATA.projectOrder) {
    for (const it of DATA.projects[pk].items) {
      const k = `${it.project}:${it.launchId}:${it.itemId}`;
      if (seen.has(k)) dups.push(k);
      seen.add(k);
      if (!(it.hasStats === true && it.hasChildren === false && it.statsTotal === 1)) {
        badLeaf.push(k);
      }
    }
  }
  return {
    pass: dups.length === 0 && badLeaf.length === 0,
    observed: { totalItems: seen.size, duplicates: dups.length, nonLeaf: badLeaf.length },
    expected: { totalItems: 478, duplicates: 0, nonLeaf: 0 },
  };
});

check('AUD-05', 'dataset', 'Mock realism check', 'PASSED launches do not contain FAILED items (status consistency)', () => {
  const inconsistent = [];
  for (const pk of DATA.projectOrder) {
    const lMap = Object.fromEntries(DATA.projects[pk].launches.map((l) => [l.launchId, l]));
    for (const it of DATA.projects[pk].items) {
      if (lMap[it.launchId].status === 'PASSED' && it.status === 'FAILED') {
        inconsistent.push(`${pk}:${it.launchId}:${it.itemId}`);
      }
    }
  }
  return {
    pass: inconsistent.length === 0,
    observed: { inconsistentCount: inconsistent.length, sample: inconsistent.slice(0, 5) },
    expected: { inconsistentCount: 0 },
    note: 'Mock data quirk: PASSED launches in payments-api and/or clearing contain FAILED child items.',
  };
});

check('AUD-06', 'dataset', 'Mock realism check', 'Item startMs >= parent launch startMs (timestamp monotonicity)', () => {
  const earlier = [];
  for (const pk of DATA.projectOrder) {
    const lMap = Object.fromEntries(DATA.projects[pk].launches.map((l) => [l.launchId, l]));
    for (const it of DATA.projects[pk].items) {
      if (it.startMs < lMap[it.launchId].startMs) {
        earlier.push(`${pk}:${it.launchId}:${it.itemId}`);
      }
    }
  }
  return {
    pass: earlier.length === 0,
    observed: { itemsBeforeLaunchStart: earlier.length, sample: earlier.slice(0, 5) },
    expected: { itemsBeforeLaunchStart: 0 },
    note: 'Mock timestamps subtract offsets from launch.startMs instead of adding them.',
  };
});

// =========================================================================
// 2. Query Bounds & Empty-Text Narrowing
// =========================================================================
check('AUD-07', 'validation', 'BACKEND_CONTRACT §3.3', 'Empty text + automatic 14d_auto window alone is rejected (narrowing_required)', () => {
  const r = V3.validateQuery(V3.emptyQuery());
  return {
    pass: r.ok === false && r.code === 'val.needNarrowing',
    observed: r,
    expected: { ok: false, code: 'val.needNarrowing' },
  };
});

check('AUD-08', 'validation', 'BACKEND_CONTRACT §3.3', 'Empty text + explicit 14d window alone is accepted', () => {
  const q = V3.emptyQuery();
  q.window = '14d';
  const r = V3.validateQuery(q);
  return {
    pass: r.ok === true,
    observed: r,
    expected: { ok: true },
  };
});

check('AUD-09', 'validation', 'BACKEND_CONTRACT §3.3 L92', 'Empty text + includeInterrupted=true alone (14d_auto) MUST be rejected as non-narrowing', () => {
  const q = V3.emptyQuery();
  q.includeInterrupted = true;
  const r = V3.validateQuery(q);
  return {
    pass: r.ok === false,
    observed: r,
    expected: { ok: false, code: 'narrowing_required' },
    note: 'shared-engine.js:196 includes Boolean(q.includeInterrupted) in hasExplicitNarrowing, diverging from contract §3.3.',
  };
});

check('AUD-10', 'validation', 'BACKEND_CONTRACT §3.3 L89', 'Empty text + ALL 4 statuses selected (14d_auto) MUST be rejected as non-narrowing', () => {
  const q = V3.emptyQuery();
  q.statuses = ['PASSED', 'FAILED', 'SKIPPED', 'INTERRUPTED'];
  const r = V3.validateQuery(q);
  return {
    pass: r.ok === false,
    observed: r,
    expected: { ok: false, code: 'narrowing_required' },
    note: 'shared-engine.js:190 only checks statuses.length > 0 instead of proper subset 1..3.',
  };
});

check('AUD-11', 'validation', 'BACKEND_CONTRACT §3.2 L66', 'scenarioName with 1 non-ws char ("a", "  a  ") rejected; 2 non-ws chars ("ab", "a b") accepted', () => {
  const q1 = Object.assign(V3.emptyQuery(), { text: 'a' });
  const q2 = Object.assign(V3.emptyQuery(), { text: '  a  ' });
  const q3 = Object.assign(V3.emptyQuery(), { text: 'ab' });
  const q4 = Object.assign(V3.emptyQuery(), { text: 'a b' });
  const q5 = Object.assign(V3.emptyQuery(), { text: '   ' });
  const obs = {
    a: V3.validateQuery(q1),
    paddedA: V3.validateQuery(q2),
    ab: V3.validateQuery(q3),
    aSpaceB: V3.validateQuery(q4),
    spacesOnly: V3.validateQuery(q5),
  };
  const pass = !obs.a.ok && !obs.paddedA.ok && obs.ab.ok && obs.aSpaceB.ok && !obs.spacesOnly.ok;
  return { pass, observed: obs, expected: { a: false, paddedA: false, ab: true, aSpaceB: true, spacesOnly: false } };
});

check('AUD-12', 'validation', 'BACKEND_CONTRACT §3.2 L66', 'scenarioName 400 chars valid; 401 trimmed rejected; 401 raw w/ outer spaces rejected per contract', () => {
  const r400 = V3.validateQuery(Object.assign(V3.emptyQuery(), { text: 'a'.repeat(400) }));
  const r401 = V3.validateQuery(Object.assign(V3.emptyQuery(), { text: 'a'.repeat(401) }));
  const r401Padded = V3.validateQuery(Object.assign(V3.emptyQuery(), { text: ' ' + 'a'.repeat(399) + ' ' }));
  return {
    pass: r400.ok === true && r401.ok === false && r401Padded.ok === false,
    observed: { len400: r400, len401: r401, raw401Trimmed399: r401Padded },
    expected: { len400: true, len401: false, raw401Trimmed399: false },
    note: 'shared-engine.js:165-166 trims BEFORE checking .length > 400 (contract checks raw UTF-16 length <= 400).',
  };
});

check('AUD-13', 'validation', 'BACKEND_CONTRACT §3.2 L67', 'testCaseId with leading/trailing whitespace (" TC-SET-0412 ") rejected per contract', () => {
  const q = Object.assign(V3.emptyQuery(), { mode: 'testCaseId', text: ' TC-SET-0412 ' });
  const r = V3.validateQuery(q);
  return {
    pass: r.ok === false,
    observed: r,
    expected: { ok: false, code: 'invalid_test_case_id' },
    note: 'shared-engine.js silently trims testCaseId.',
  };
});

check('AUD-14', 'validation', 'BACKEND_CONTRACT §3.4 L96', 'launchName > 400 chars rejected (text_too_long)', () => {
  const q = Object.assign(V3.emptyQuery(), { launchName: 'x'.repeat(401) });
  const r = V3.validateQuery(q);
  return {
    pass: r.ok === false,
    observed: r,
    expected: { ok: false, code: 'text_too_long' },
    note: 'shared-engine.js does not enforce launchName max 400 chars.',
  };
});

check('AUD-15', 'validation', 'BACKEND_CONTRACT §3.2 & §4.2', 'ASCII control chars (\\n, \\u0000) in scenarioName or tags rejected', () => {
  const rName = V3.validateQuery(Object.assign(V3.emptyQuery(), { text: 'margin\u0000call' }));
  const rTag = V3.parseTag('env:sit\u0007');
  return {
    pass: rName.ok === false && rTag.ok === false,
    observed: { scenarioNameWithNul: rName, tagWithBel: rTag },
    expected: { scenarioNameWithNul: false, tagWithBel: false },
    note: 'shared-engine.js does not reject U+0000..001F / U+007F control characters.',
  };
});

check('AUD-16', 'validation', 'BACKEND_CONTRACT §3.3 L75', 'window="24h" preset supported (not silently widened to 14d)', () => {
  const q24 = Object.assign(V3.emptyQuery(), { window: '24h', statuses: ['FAILED'] });
  const q14 = Object.assign(V3.emptyQuery(), { window: '14d', statuses: ['FAILED'] });
  const r24 = V3.executeSearch('clearing', q24, { pageSize: 100 });
  const r14 = V3.executeSearch('clearing', q14, { pageSize: 100 });
  // clearing has launches older than 24h (e.g. #4280 is 27h old) that have FAILED items
  return {
    pass: r24.coveredLaunches < r14.coveredLaunches,
    observed: { covered24h: r24.coveredLaunches, covered14d: r14.coveredLaunches },
    expected: 'covered24h < covered14d',
    note: 'computeWindowBounds in shared-engine.js:254-267 omits "24h" and falls through to 14d.',
  };
});

check('AUD-17', 'validation', 'BACKEND_CONTRACT §3.3 L76', 'Custom date range max 90d boundary (7,776,000,000 ms)', () => {
  // 2026-09-06T00:00:00Z to 2026-12-05T23:59:59Z = 90d + 86,399,000 ms (90.99999 days)
  const r90plus = V3.validateQuery(Object.assign(V3.emptyQuery(), { window: 'custom', dateFrom: '2026-09-06', dateTo: '2026-12-05' }));
  // 2026-09-05 to 2026-12-05 = 91d + 86,399,000 ms
  const r91 = V3.validateQuery(Object.assign(V3.emptyQuery(), { window: 'custom', dateFrom: '2026-09-05', dateTo: '2026-12-05' }));
  // Future range 2028
  const rFuture = V3.validateQuery(Object.assign(V3.emptyQuery(), { window: 'custom', dateFrom: '2028-01-01', dateTo: '2028-01-05' }));
  // Pre-2000 range
  const rOld = V3.validateQuery(Object.assign(V3.emptyQuery(), { window: 'custom', dateFrom: '1999-01-01', dateTo: '1999-01-05' }));
  const spanMs90plus = Date.parse('2026-12-05T23:59:59Z') - Date.parse('2026-09-06T00:00:00Z');
  return {
    pass: !r90plus.ok && !r91.ok && !rFuture.ok && !rOld.ok,
    observed: { spanMs90plus, maxContractMs: 7776000000, r90plus, r91, rFuture, rOld },
    expected: 'All 4 rejected (span > 90d, future > now+24h, pre-2000)',
    note: 'shared-engine.js:178 uses + 86400000 tolerance allowing 90d23h59m59s, and omits pre-2000 / future > now+24h checks.',
  };
});

// =========================================================================
// 3. Two-Level Tag Parsing & Semantics
// =========================================================================
check('AUD-18', 'tags', 'BACKEND_CONTRACT §4.2', 'Comma rejection in kv (region:hk,sg) and bare tag (a,b) returns comma_not_supported', () => {
  const r1 = V3.parseTag('region:hk,sg');
  const r2 = V3.parseTag('a,b');
  const r3 = V3.validateQuery(Object.assign(V3.emptyQuery(), { lattr: ['region:hk,sg'] }));
  const r4 = V3.validateQuery(Object.assign(V3.emptyQuery(), { iattr: ['x,y'] }));
  const pass = !r1.ok && r1.apiCode === 'comma_not_supported' && !r2.ok && r2.apiCode === 'comma_not_supported' && !r3.ok && !r4.ok;
  return { pass, observed: { kvComma: r1, bareComma: r2, queryLattr: r3, queryIattr: r4 }, expected: 'All rejected with comma_not_supported' };
});

check('AUD-19', 'tags', 'BACKEND_CONTRACT §4.2', 'Colon-in-value preserved (a:b:c -> key "a", value "b:c") and bare tag parsed cleanly', () => {
  const r1 = V3.parseTag('a:b:c');
  const r2 = V3.parseTag('build:rel:2026.12.05-rc1');
  const r3 = V3.parseTag('eod-critical');
  const r4 = V3.parseTag(':missingKey');
  const r5 = V3.parseTag('missingVal:');
  const r6 = V3.parseTag('   ');
  const pass =
    r1.ok && r1.key === 'a' && r1.value === 'b:c' && !r1.isBare &&
    r2.ok && r2.key === 'build' && r2.value === 'rel:2026.12.05-rc1' &&
    r3.ok && r3.isBare && r3.key === null && r3.value === 'eod-critical' &&
    !r4.ok && !r5.ok && !r6.ok;
  return { pass, observed: { r1, r2, r3, r4, r5, r6 }, expected: 'a:b:c splits on first colon; bare ok; empty key/val/blank rejected' };
});

check('AUD-20', 'tags', 'BACKEND_CONTRACT §4.2 L165-168', 'Edge whitespace ("env: sit"), internal prefix ("pf.seed_batch:01"), key/val > 128 rejected per contract', () => {
  const rWs = V3.parseTag('env: sit');
  const rSeed = V3.parseTag('pf.seed_batch:01');
  const rSeed2 = V3.parseTag('seed_id:99');
  const rLongKey = V3.parseTag('k'.repeat(129) + ':v');
  const rLongVal = V3.parseTag('k:' + 'v'.repeat(129));
  return {
    pass: !rWs.ok && !rSeed.ok && !rSeed2.ok && !rLongKey.ok && !rLongVal.ok,
    observed: { edgeWs: rWs, pfSeed: rSeed, seed: rSeed2, longKey129: rLongKey, longVal129: rLongVal },
    expected: 'All 5 rejected by strict backend grammar',
    note: 'parseTag in shared-engine.js trims whitespace around ":" and lacks prefix / 128-char length checks.',
  };
});

check('AUD-21', 'tags', 'BACKEND_CONTRACT §4.1 & §4.3', 'lattr max 8, iattr max 5, lattr max 1 same-key OR, iattr rejects same-key distinct values (via canAddTag)', () => {
  const l8 = ['k1:v', 'k2:v', 'k3:v', 'k4:v', 'k5:v', 'k6:v', 'k7:v', 'k8:v'];
  const l9 = V3.canAddTag(l8, 'launch', 'k9:v');
  const i5 = ['c1:v', 'c2:v', 'c3:v', 'c4:v', 'c5:v'];
  const i6 = V3.canAddTag(i5, 'case', 'c6:v');
  const lOr1 = V3.canAddTag(['env:sit'], 'launch', 'env:uat');
  const lOr1Third = V3.canAddTag(['env:sit', 'env:uat'], 'launch', 'env:preprod');
  const lOr2 = V3.canAddTag(['env:sit', 'env:uat', 'region:hk'], 'launch', 'region:sg');
  const iSameKey = V3.canAddTag(['component:Margin Calculation'], 'case', 'component:Settlement');
  const pass = !l9.ok && !i6.ok && lOr1.ok && lOr1Third.ok && !lOr2.ok && !iSameKey.ok;
  return {
    pass,
    observed: {
      lattr9th: l9.code,
      iattr6th: i6.code,
      lattr1stOrKey: lOr1.ok,
      lattr1stOrKey3rdVal: lOr1Third.ok,
      lattr2ndOrKey: lOr2.code,
      iattrSameKey: iSameKey.code,
    },
    expected: 'lattr<=8, iattr<=5, 1 OR key allowed (incl 3rd val), 2nd OR key rejected, iattr same-key rejected',
  };
});

check('AUD-22', 'tags', 'BACKEND_CONTRACT §4.3', 'Inherited launch tag trap (#4316): launch has component:Margin Calculation, items own Settlement -> 0 leaked rows', () => {
  const q = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const r = V3.executeSearch('clearing', q, { page: 1, pageSize: 100 });
  const r2 = V3.executeSearch('clearing', q, { page: 2, pageSize: 100 });
  const allRows = r.rows.concat(r2.rows);
  const leaked4316 = allRows.filter((row) => row.launchId === 4316);
  const directCheck = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), {
    launchName: 'inherited-tag-probe',
    iattr: ['component:Margin Calculation'],
  }));
  return {
    pass: allRows.length === 138 && leaked4316.length === 0 && directCheck.actualMatchedForDebug === 0,
    observed: { flagshipTotal: allRows.length, leakedFrom4316: leaked4316.length, directProbe4316: directCheck.actualMatchedForDebug },
    expected: { flagshipTotal: 138, leakedFrom4316: 0, directProbe4316: 0 },
  };
});

check('AUD-23', 'tags', 'BACKEND_CONTRACT §4.4', 'SQL wildcard chars "%" and "_" in scenarioName match literally (not as wildcards)', () => {
  const rPct = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), { text: '15%' }), { pageSize: 100 });
  const rUnd = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), { text: 'ISDA_SIMM' }), { pageSize: 100 });
  const allPctContain = rPct.rows.length > 0 && rPct.rows.every((row) => row.name.includes('15%'));
  const allUndContain = rUnd.rows.length > 0 && rUnd.rows.every((row) => row.name.includes('ISDA_SIMM'));
  return {
    pass: allPctContain && allUndContain,
    observed: { pctMatches: rPct.actualMatchedForDebug, allPctContain, undMatches: rUnd.actualMatchedForDebug, allUndContain },
    expected: 'Literal substring match > 0 and every match contains literal token',
  };
});

// =========================================================================
// 4. Flagship Multi-Page, Launch Exclusion, Identity & totalAccuracy
// =========================================================================
check('AUD-24', 'pagination', 'Handoff L45 / V3_DESIGN_EXPLORATION §7', 'clearing flagship yields 138 FAILED (50/50/38 across 3 pages); 142 with includeInterrupted=true', () => {
  const q = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const p1 = V3.executeSearch('clearing', q, { page: 1, pageSize: 50 });
  const p2 = V3.executeSearch('clearing', q, { page: 2, pageSize: 50 });
  const p3 = V3.executeSearch('clearing', q, { page: 3, pageSize: 50 });
  const qInt = V3.cloneQuery(q);
  qInt.includeInterrupted = true;
  const pInt = V3.executeSearch('clearing', qInt, { page: 1, pageSize: 100 });
  const ids = new Set(p1.rows.concat(p2.rows, p3.rows).map((r) => `${r.launchId}:${r.itemId}`));
  const pass = p1.rows.length === 50 && p2.rows.length === 50 && p3.rows.length === 38 && ids.size === 138 && pInt.actualMatchedForDebug === 142;
  return {
    pass,
    observed: { p1: p1.rows.length, p2: p2.rows.length, p3: p3.rows.length, uniqueKeys: ids.size, withInterrupted: pInt.actualMatchedForDebug },
    expected: { p1: 50, p2: 50, p3: 38, uniqueKeys: 138, withInterrupted: 142 },
  };
});

check('AUD-25', 'fallback', 'BACKEND_CONTRACT §6.3', 'payments-api (unconfigured anchor) auto-routes to Path D capped at 18 of 21 launches (72 FAILED = 25/25/22)', () => {
  const q = V3.cloneQuery(DATA.projects['payments-api'].flagshipQuery);
  const p1 = V3.executeSearch('payments-api', q, { page: 1, pageSize: 25 });
  const p2 = V3.executeSearch('payments-api', q, { page: 2, pageSize: 25 });
  const p3 = V3.executeSearch('payments-api', q, { page: 3, pageSize: 25 });
  const distinctLaunches = new Set(p1.rows.concat(p2.rows, p3.rows).map((r) => r.launchId));
  const pass =
    p1.pathKind === 'path_d_unconfigured' &&
    p1.coveredLaunches === 18 &&
    p1.candidateLaunches === 21 &&
    distinctLaunches.size === 18 &&
    p1.rows.length === 25 && p2.rows.length === 25 && p3.rows.length === 22 &&
    p1.total === 72 && p1.totalKind === 'exact_within_bounds';
  return {
    pass,
    observed: {
      pathKind: p1.pathKind,
      covered: p1.coveredLaunches,
      candidate: p1.candidateLaunches,
      distinctLaunches: distinctLaunches.size,
      pages: [p1.rows.length, p2.rows.length, p3.rows.length],
      total: p1.total,
      totalKind: p1.totalKind,
    },
    expected: { pathKind: 'path_d_unconfigured', covered: 18, candidate: 21, pages: [25, 25, 22], total: 72, totalKind: 'exact_within_bounds' },
  };
});

check('AUD-26', 'scope', 'BACKEND_CONTRACT §3.4 L104', 'executeSearch excludes IN_PROGRESS DEFAULT launches (synthetic injection test, restored immediately)', () => {
  const proj = DATA.projects.clearing;
  const fakeLaunch = {
    launchId: 99999, number: 99999, name: 'live-in-progress-probe',
    status: 'IN_PROGRESS', mode: 'DEFAULT',
    startTime: new Date(DATA.NOW_MS - 60000).toISOString(),
    startMs: DATA.NOW_MS - 60000,
    cohortRank: 0, excludedFromDashboard: true, exclusionReason: null,
    attrs: ['env:sit'],
  };
  const fakeItem = Object.assign({}, proj.items[0], {
    launchId: 99999, itemId: 999991, launchStatus: 'IN_PROGRESS',
    name: 'UNIQUE_IN_PROGRESS_SENTINEL_XYZ',
  });
  proj.launches.push(fakeLaunch);
  proj.items.push(fakeItem);
  let res;
  try {
    res = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), { text: 'UNIQUE_IN_PROGRESS_SENTINEL_XYZ' }));
  } finally {
    proj.launches.pop();
    proj.items.pop();
  }
  return {
    pass: res.actualMatchedForDebug === 0,
    observed: { matchedInProgressItems: res.actualMatchedForDebug },
    expected: { matchedInProgressItems: 0 },
    note: 'shared-engine.js:327-334 checks mode !== DEFAULT and INTERRUPTED but omits status === IN_PROGRESS.',
  };
});

check('AUD-27', 'identity', 'BACKEND_CONTRACT §7.1', 'Case-sensitive exact testCaseId: TC-SET-0412 (14 rows) vs tc-set-0412 (3 rows) with colliding hash 1540291327', () => {
  const rUpper = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), { mode: 'testCaseId', text: 'TC-SET-0412' }), { pageSize: 50 });
  const rLower = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), { mode: 'testCaseId', text: 'tc-set-0412' }), { pageSize: 50 });
  const upperExact = rUpper.rows.every((r) => r.testCaseId === 'TC-SET-0412' && r.testCaseHash === 1540291327);
  const lowerExact = rLower.rows.every((r) => r.testCaseId === 'tc-set-0412' && r.testCaseHash === 1540291327);
  const pass = rUpper.rows.length === 14 && rLower.rows.length === 3 && upperExact && lowerExact;
  return {
    pass,
    observed: { upperCount: rUpper.rows.length, lowerCount: rLower.rows.length, upperExact, lowerExact },
    expected: { upperCount: 14, lowerCount: 3, upperExact: true, lowerExact: true },
  };
});

check('AUD-28', 'identity', 'API_SCHEMA_V3 L317-318', 'dupTcidMap scopes duplicates strictly per (launchId, testCaseId) not globally across page', () => {
  const rUpper = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), { mode: 'testCaseId', text: 'TC-SET-0412' }), { pageSize: 50 });
  // Only launch #4301 has 2 copies of TC-SET-0412; launches #4302..#4283 have 1 each!
  const dupMapKeys = Object.keys(rUpper.dupTcidMap);
  const hasLaunchScopedKey = dupMapKeys.some((k) => k.includes(':'));
  return {
    pass: hasLaunchScopedKey,
    observed: { dupTcidMap: rUpper.dupTcidMap },
    expected: 'Keyed by (launchId, testCaseId) so only #4301 pair is flagged, not all 14 rows across 13 launches',
    note: 'shared-engine.js:413-416 keys dupTcidMap by testCaseId alone, causing false "Duplicate ID" badges on single-occurrence launches.',
  };
});

check('AUD-29', 'identity', 'BACKEND_CONTRACT §7.2', 'Unavailable items return exact error & NEVER substitute same-testCaseId sibling', () => {
  const d404p1 = V3.fetchExecutionDetail('clearing', 4303, 91012, false); // shares TC-MRG-0115 with 91011
  const d404p3 = V3.fetchExecutionDetail('clearing', 4314, 91106, false); // shares TC-MRG-0244 with 91103, 91104
  const d403p3 = V3.fetchExecutionDetail('clearing', 4315, 91109, false);
  const dUnav = V3.fetchExecutionDetail('clearing', 4315, 91112, false);
  const dMismatch = V3.fetchExecutionDetail('clearing', 4301, 91011, false); // item 91011 belongs to 4303, not 4301
  const dRevoked = V3.fetchExecutionDetail('clearing', 4301, 91001, true);
  const pass =
    !d404p1.ok && d404p1.error === 'deleted_404' &&
    !d404p3.ok && d404p3.error === 'deleted_404' &&
    !d403p3.ok && d403p3.error === 'forbidden_403' &&
    !dUnav.ok && dUnav.error === 'evidence_unavailable' &&
    !dMismatch.ok && dMismatch.error === 'deleted_404' &&
    !dRevoked.ok && dRevoked.error === 'err_403_revoked';
  return {
    pass,
    observed: {
      p1_404: d404p1.error,
      p3_404: d404p3.error,
      p3_403: d403p3.error,
      p3_unav: dUnav.error,
      launchMismatch: dMismatch.error,
      revoked: dRevoked.error,
    },
    expected: 'All 6 return ok:false with exact error code & zero sibling substitution',
  };
});

check('AUD-30', 'pagination', 'BACKEND_CONTRACT §8.3', 'Page 1 totalAccuracy with iattr post-filter & testCaseId post-filter when hasNext=true', () => {
  const qFlag = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const p1Iattr = V3.executeSearch('clearing', qFlag, { page: 1, pageSize: 50 });
  const p3Iattr = V3.executeSearch('clearing', qFlag, { page: 3, pageSize: 50 });
  // Simulate testCaseId query with hasNext=true using pageSize=10
  const p1Tcid = V3.executeSearch('clearing', Object.assign(V3.emptyQuery(), { mode: 'testCaseId', text: 'TC-SET-0412' }), { page: 1, pageSize: 10 });
  const iattrWithholdsTotal = p1Iattr.total === null && p1Iattr.totalKind === 'upper_bound' && typeof p1Iattr.upperBoundTotalElements === 'number';
  const tcidWithholdsTotal = p1Tcid.total === null && p1Tcid.totalKind === 'upper_bound' && typeof p1Tcid.upperBoundTotalElements === 'number';
  return {
    pass: iattrWithholdsTotal && tcidWithholdsTotal,
    observed: {
      iattrP1: { totalKind: p1Iattr.totalKind, total: p1Iattr.total, hasNext: p1Iattr.hasNext, upperBound: p1Iattr.upperBoundTotalElements ?? null },
      iattrP3End: { totalKind: p3Iattr.totalKind, total: p3Iattr.total, hasNext: p3Iattr.hasNext },
      tcidP1HasNext: { totalKind: p1Tcid.totalKind, total: p1Tcid.total, hasNext: p1Tcid.hasNext, upperBound: p1Tcid.upperBoundTotalElements ?? null },
    },
    expected: {
      iattrP1: { totalKind: 'upper_bound', total: null, upperBound: 'number' },
      tcidP1HasNext: { totalKind: 'upper_bound', total: null, upperBound: 'number' },
    },
    passNote: `V3.1 remediation verified: both iattr P1 (upperBound=${p1Iattr.upperBoundTotalElements}) and multi-page testCaseId P1 (upperBound=${p1Tcid.upperBoundTotalElements}) emit totalAccuracy="upper_bound" with total=null.`,
    note: 'Prototype withholds total on iattr P1 using "unknown" (lacks "upper_bound" enum & upperBoundTotalElements), AND reports "exact" on multi-page testCaseId!',
  };
});

// =========================================================================
// 5. Sort Gating & i18n Parity
// =========================================================================
check('AUD-31', 'sort', 'BACKEND_CONTRACT §3.5', 'Sort selector enables ONLY MVP sort (startTime_desc); gated sorts disabled & rejected with 400 sort_not_enabled', () => {
  // Re-audit refinement (V3.1): check enabled vs disabled <option> elements AND executeSearch() gate.
  const tr = I18N.createTranslator('en');
  const html = V3.renderSortOptions('startTime_desc', tr);
  const optionTags = [...html.matchAll(/<option\b([^>]*)>/g)].map((m) => m[1]);
  const enabledOptions = [];
  const disabledOptions = [];
  for (const attrs of optionTags) {
    const valMatch = attrs.match(/value="([^"]+)"/);
    if (!valMatch) continue;
    if (/\bdisabled\b/.test(attrs)) disabledOptions.push(valMatch[1]);
    else enabledOptions.push(valMatch[1]);
  }
  const q = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const rejName = V3.executeSearch('clearing', q, { sort: 'name_asc' });
  const rejTimeAsc = V3.executeSearch('clearing', q, { sort: 'startTime_asc' });
  const rejStatus = V3.executeSearch('clearing', q, { sort: 'status_asc' });
  const pass =
    enabledOptions.length === 1 &&
    enabledOptions[0] === 'startTime_desc' &&
    !rejName.ok && rejName.httpStatus === 400 && rejName.error === 'sort_not_enabled' &&
    !rejTimeAsc.ok && rejTimeAsc.httpStatus === 400 && rejTimeAsc.error === 'sort_not_enabled' &&
    !rejStatus.ok && rejStatus.httpStatus === 400 && rejStatus.error === 'sort_not_enabled';
  return {
    pass,
    observed: {
      enabledOptions,
      disabledOptions,
      engineRejects: { name_asc: rejName, startTime_asc: rejTimeAsc, status_asc: rejStatus },
    },
    expected: {
      enabledOptions: ['startTime_desc'],
      disabledOptions: 'pending verification options carry disabled attribute',
      engineRejects: '400 sort_not_enabled',
    },
    passNote: 'V3.1 remediation verified: only startTime_desc is enabled; 4 pending sorts carry disabled attribute and executeSearch rejects them with 400 sort_not_enabled.',
    note: 'Sort selector allows unverified gated sorts or executeSearch failed to return 400 sort_not_enabled.',
  };
});

check('AUD-34', 'pagination', 'BACKEND_CONTRACT §8.3 L530-533', 'partial_cap (200/540, no failed launches/scan halt) vs partial_coverage null-count invariant', () => {
  const qNoPost = Object.assign(V3.emptyQuery(), { statuses: ['FAILED'], window: '14d' });
  const rCapPlain = V3.executeSearch('clearing', qNoPost, { simState: 'partial_cap', page: 1, pageSize: 50 });
  const qFlag = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const rCapIattr = V3.executeSearch('clearing', qFlag, { simState: 'partial_cap', page: 1, pageSize: 50 });
  // Per BACKEND_CONTRACT §8.3: pure 200/540 launch cap (0 failures, 0 scan-budget stop) is
  // exact_within_bounds (no post-filter) or upper_bound (post-filter active).
  // When totalAccuracy === 'partial_coverage', BOTH totalElements and upperBoundTotalElements MUST be null.
  const nullInvariantPlain = rCapPlain.totalKind !== 'partial_coverage' || (rCapPlain.total === null && rCapPlain.upperBoundTotalElements === null);
  const nullInvariantIattr = rCapIattr.totalKind !== 'partial_coverage' || (rCapIattr.total === null && rCapIattr.upperBoundTotalElements === null);
  const pass = nullInvariantPlain && nullInvariantIattr && rCapPlain.totalKind === 'exact_within_bounds';
  return {
    pass,
    observed: {
      capPlain: { totalKind: rCapPlain.totalKind, total: rCapPlain.total, upperBound: rCapPlain.upperBoundTotalElements },
      capIattr: { totalKind: rCapIattr.totalKind, total: rCapIattr.total, upperBound: rCapIattr.upperBoundTotalElements },
    },
    expected: {
      capPlain: { totalKind: 'exact_within_bounds', total: 'number', upperBound: null },
      partialCoverageInvariant: 'totalElements === null AND upperBoundTotalElements === null',
    },
    passNote: 'V3.2 remediation verified: simState=partial_cap now emits exact_within_bounds (plain) / upper_bound (iattr), reserving partial_coverage (both null) for partial launch failure.',
    note: 'Minor residual V3.1 nuance: simState=partial_cap emits totalKind="partial_coverage" with non-null total / upperBoundTotalElements; contract §8.3 reserves partial_coverage (both null) for failed launches or scan-budget/deadline stops.',
  };
});

check('AUD-35', 'errors', 'API_SCHEMA_V3 §2 & §1.1', 'Custom date pre-2000 / future error apiCode matches canonical invalid_time_range', () => {
  const rFuture = V3.validateQuery(Object.assign(V3.emptyQuery(), { window: 'custom', dateFrom: '2028-01-01', dateTo: '2028-01-05' }));
  const rOld = V3.validateQuery(Object.assign(V3.emptyQuery(), { window: 'custom', dateFrom: '1999-01-01', dateTo: '1999-01-05' }));
  const pass = rFuture.apiCode === 'invalid_time_range' && rOld.apiCode === 'invalid_time_range';
  return {
    pass,
    observed: { futureApiCode: rFuture.apiCode, oldApiCode: rOld.apiCode },
    expected: { futureApiCode: 'invalid_time_range', oldApiCode: 'invalid_time_range' },
    passNote: 'V3.2 remediation verified: pre-2000 and future custom date validation now emits canonical apiCode "invalid_time_range".',
    note: 'Boundary check rejects correctly (AUD-17 PASS), but mock apiCode is "window_out_of_bounds" vs canonical API_SCHEMA_V3 "invalid_time_range".',
  };
});

// =========================================================================
// 6. V3.2 Integrated Prototype Checks (AUD-36..AUD-42)
// =========================================================================
check('AUD-36', 'ranking', 'V32_DESIGN_SPEC HYB-03 / Handoff L24', 'rankDifferentiatingTags() determinism, 5-tier prioritization, folding single-value filter tags & zero hardcoded clearing keys', () => {
  const fnSrc = V3.rankDifferentiatingTags.toString().toLowerCase();
  const forbidden = ['clearing', 'margin', 'cycle_id', 'instrument_type', 'settlement', 'novation', 'collateral', 'simm', 'hkex', 'eod'];
  const domainHits = forbidden.filter((w) => fnSrc.includes(w));

  // Synthetic 3-row fixture testing all 5 tiers deterministically
  const synthRows = [
    { launchId: 1, itemId: 101, name: 'Same Scenario', testCaseId: 'T-1', launchAttrs: ['fixed:1', 'env:sit', 'const:yes', 'sib:alpha'], itemAttrs: ['comp:A', 'tier:p0', 'c_const:x'] },
    { launchId: 2, itemId: 102, name: 'Same Scenario', testCaseId: 'T-1', launchAttrs: ['fixed:1', 'env:sit', 'const:yes', 'sib:beta'], itemAttrs: ['comp:A', 'tier:p1', 'c_const:x'] },
    { launchId: 3, itemId: 103, name: 'Other Scenario', testCaseId: 'T-2', launchAttrs: ['fixed:1', 'env:uat', 'const:yes', 'vary:only3'], itemAttrs: ['comp:A', 'tier:p0', 'c_const:x'] },
  ];
  const synthApplied = Object.assign(V3.emptyQuery(), {
    lattr: ['fixed:1', 'env:sit', 'env:uat'],
    iattr: ['comp:A'],
  });
  const m1 = V3.rankDifferentiatingTags(synthRows, synthApplied);
  const m2 = V3.rankDifferentiatingTags(synthRows, synthApplied);
  const deterministic = JSON.stringify(m1) === JSON.stringify(m2);

  const r101L = m1['1:101'].launch;
  const r103L = m1['3:103'].launch;
  const tierByTag101 = Object.fromEntries(r101L.ranked.map((x) => [x.tag, x.tier]));
  const tierByTag103 = Object.fromEntries(r103L.ranked.map((x) => [x.tag, x.tier]));
  const foldedOk = r101L.folded.includes('fixed:1') && !r101L.rankedTags.includes('fixed:1') && m1['1:101'].case.folded.includes('comp:A');
  const tiersOk =
    tierByTag101['sib:alpha'] === 0 &&
    tierByTag101['env:sit'] === 1 &&
    tierByTag103['vary:only3'] === 2 &&
    tierByTag101['const:yes'] === 3;

  // Also test on real clearing flagship Page 1 + payments-api Page 1
  const clFlag = V3.executeSearch('clearing', V3.cloneQuery(DATA.projects.clearing.flagshipQuery), { page: 1, pageSize: 50 });
  const clRank = V3.rankDifferentiatingTags(clFlag.rows, DATA.projects.clearing.flagshipQuery);
  const clRow1Folded = clRank['4301:91001'].launch.folded.includes('cycle_id:20261205-001') &&
    clRank['4301:91001'].case.folded.includes('component:Margin Calculation');

  const pass = domainHits.length === 0 && deterministic && foldedOk && tiersOk && clRow1Folded;
  return {
    pass,
    observed: {
      domainHits,
      deterministic,
      foldedOk,
      tierByTag101,
      tierByTag103,
      clRow1TopLaunch: clRank['4301:91001'].launch.rankedTags.slice(0, 3),
      clRow1TopCase: clRank['4301:91001'].case.rankedTags.slice(0, 3),
      clRow1Folded,
    },
    expected: '0 domain leaks, deterministic, tiers 0..3 exact, single-value applied filters folded (tier 4)',
    passNote: 'V3.2 verified: 5-tier generic ranker is deterministic, folds exact single-value filters, and contains 0 clearing keywords.',
  };
});

check('AUD-37', 'presets', 'V32_DESIGN_SPEC HYB-04 / BACKEND_CONTRACT §4.1', 'heavy preset stays within lattr<=8 & iattr<=5 (10 tags, 13 chips) and matches rows on clearing & payments-api', () => {
  const tr = I18N.createTranslator('en');
  const obs = {};
  let allOk = true;
  for (const pk of ['clearing', 'payments-api']) {
    const q = V3.buildPresetQuery(pk, 'heavy');
    const val = V3.validateQuery(q);
    const res = V3.executeSearch(pk, q, { page: 1, pageSize: 50 });
    const chips = V3.buildDiffChips(q, q, tr);
    const orKeys = (() => {
      const m = {};
      q.lattr.forEach((t) => { const p = V3.parseTag(t); if (p.ok && !p.isBare) m[p.key] = (m[p.key] || 0) + 1; });
      return Object.entries(m).filter(([, c]) => c > 1).map(([k]) => k);
    })();
    const iattrSameKey = (() => {
      const m = {};
      q.iattr.forEach((t) => { const p = V3.parseTag(t); if (p.ok && !p.isBare) m[p.key] = (m[p.key] || 0) + 1; });
      return Object.values(m).some((c) => c > 1);
    })();
    const ok = val.ok && q.lattr.length <= 8 && q.iattr.length <= 5 &&
      (q.lattr.length + q.iattr.length) === 10 && chips.length === 13 &&
      orKeys.length <= 1 && !iattrSameKey && res.ok && res.actualMatchedForDebug > 0;
    if (!ok) allOk = false;
    obs[pk] = { valid: val.ok, lattr: q.lattr.length, iattr: q.iattr.length, chips: chips.length, orKeys, iattrSameKey, matched: res.actualMatchedForDebug };
  }
  return {
    pass: allOk,
    observed: obs,
    expected: 'Both projects: valid, lattr<=8 (6), iattr<=5 (4), <=1 OR key, 0 iattr same-key, 13 chips, matched > 0',
    passNote: 'V3.2 verified: heavy preset stays inside contract bounds on both clearing (1 match) and payments-api (2 matches).',
  };
});

check('AUD-38', 'presets', 'V32_DESIGN_SPEC HYB-06', 'longLog multi-line stack traces (22 lines clearing, 10 lines payments-api) present without inflating leaf counts', () => {
  const cl = DATA.projects.clearing;
  const pa = DATA.projects['payments-api'];
  const i91001 = cl.items.find((x) => x.launchId === 4301 && x.itemId === 91001);
  const i91102 = cl.items.find((x) => x.launchId === 4314 && x.itemId === 91102);
  const i50001 = pa.items.find((x) => x.launchId === 2122 && x.itemId === 50001);
  const pass =
    cl.items.length === 324 && pa.items.length === 154 &&
    Boolean(i91001 && i91001.logs.length === 22) &&
    Boolean(i91102 && i91102.logs.length === 22) &&
    Boolean(i50001 && i50001.logs.length === 10);
  return {
    pass,
    observed: {
      clearingTotalItems: cl.items.length,
      paymentsTotalItems: pa.items.length,
      cl_4301_91001_lines: i91001 ? i91001.logs.length : null,
      cl_4314_91102_lines: i91102 ? i91102.logs.length : null,
      pa_2122_50001_lines: i50001 ? i50001.logs.length : null,
    },
    expected: { clearingTotalItems: 324, paymentsTotalItems: 154, cl_lines: 22, pa_lines: 10 },
    passNote: 'V3.2 verified: 22-line (clearing) and 10-line (payments-api) stack traces present with unchanged leaf counts (324 / 154).',
  };
});

check('AUD-39', 'identity', 'V32_DESIGN_SPEC HYB-07 / DIV-09 / API_SCHEMA L499-504', 'option-hybrid-final.html computes siblings strictly from current page (res.rows), never rendering full-launch ambiguousSiblings', () => {
  const hybSrc = fs.readFileSync(path.join(PROTO_DIR, 'option-hybrid-final.html'), 'utf8');
  const ambigRefs = (hybSrc.match(/ambiguousSiblings/g) || []).length;
  const usesPageRows = /pageSiblings\s*=\s*res\.rows\.filter\(/.test(hybSrc);
  const checksSameLaunch = /r\.launchId\s*===\s*item\.launchId\s*&&\s*r\.testCaseId\s*===\s*item\.testCaseId/.test(hybSrc);
  const hasSiblingsTestId = hybSrc.includes('data-testid="fte-page-siblings"');
  const hasPreviewNoticeTestId = hybSrc.includes('data-testid="fte-preview-notice"');
  const pass = ambigRefs === 0 && usesPageRows && checksSameLaunch && hasSiblingsTestId && hasPreviewNoticeTestId;
  return {
    pass,
    observed: { ambigRefs, usesPageRows, checksSameLaunch, hasSiblingsTestId, hasPreviewNoticeTestId },
    expected: { ambigRefs: 0, usesPageRows: true, checksSameLaunch: true, hasSiblingsTestId: true, hasPreviewNoticeTestId: true },
    passNote: 'V3.2 HYB-07 verified: option-hybrid-final.html never reads detail.ambiguousSiblings and discloses page-local scope (legacy field remains in shared-engine.js solely for untouched V3.1 option-a/b/c).',
  };
});

check('AUD-40', 'pagination', 'BACKEND_CONTRACT §8.3 / AUD-34', 'partial_launch_fail emits partial_coverage (total=null, upperBound=null) on BOTH clearing and payments-api; partial_cap emits upper_bound/exact_within_bounds', () => {
  const clFlag = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const clPlain = Object.assign(V3.emptyQuery(), { statuses: ['FAILED'], window: '14d' });
  const paFlag = V3.cloneQuery(DATA.projects['payments-api'].flagshipQuery);

  const clFail = V3.executeSearch('clearing', clFlag, { simState: 'partial_launch_fail', page: 1, pageSize: 50 });
  const paFail = V3.executeSearch('payments-api', paFlag, { simState: 'partial_launch_fail', page: 1, pageSize: 25 });
  const clCapIattr = V3.executeSearch('clearing', clFlag, { simState: 'partial_cap', page: 1, pageSize: 50 });
  const clCapPlain = V3.executeSearch('clearing', clPlain, { simState: 'partial_cap', page: 1, pageSize: 50 });

  const clFailOk = clFail.totalKind === 'partial_coverage' && clFail.total === null && clFail.totalElements === null && clFail.upperBoundTotalElements === null;
  const paFailOk = paFail.totalKind === 'partial_coverage' && paFail.total === null && paFail.totalElements === null && paFail.upperBoundTotalElements === null;
  const capOk = clCapIattr.totalKind === 'upper_bound' && clCapIattr.total === null && clCapIattr.upperBoundTotalElements === 148 &&
    clCapPlain.totalKind === 'exact_within_bounds' && typeof clCapPlain.total === 'number' && clCapPlain.upperBoundTotalElements === null;

  return {
    pass: clFailOk && paFailOk && capOk,
    observed: {
      clearingPartialFail: { pathKind: clFail.pathKind, totalKind: clFail.totalKind, total: clFail.total, upperBound: clFail.upperBoundTotalElements, covered: clFail.coveredLaunches },
      paymentsPartialFail: { pathKind: paFail.pathKind, totalKind: paFail.totalKind, total: paFail.total, upperBound: paFail.upperBoundTotalElements, covered: paFail.coveredLaunches },
      clearingPartialCapIattr: { totalKind: clCapIattr.totalKind, total: clCapIattr.total, upperBound: clCapIattr.upperBoundTotalElements },
      clearingPartialCapPlain: { totalKind: clCapPlain.totalKind, total: clCapPlain.total, upperBound: clCapPlain.upperBoundTotalElements },
    },
    expected: 'partial_launch_fail triggers partial_coverage (both null) on BOTH clearing & payments-api; partial_cap emits upper_bound / exact_within_bounds',
    passNote: 'V3.2.1 verified (DIV-19 FIXED): shared-engine.js checks partial_cap / partial_launch_fail BEFORE !proj.anchorFilterConfigured; both clearing & payments-api emit partial_coverage with total=null, upperBoundTotalElements=null.',
    note: 'DIV-19 (Medium): In shared-engine.js:383, "!proj.anchorFilterConfigured" short-circuits BEFORE simState==="partial_launch_fail" (L396) & "partial_cap" (L391), so selecting partial_launch_fail on payments-api silently renders path_d_unconfigured (exact_within_bounds)! clearing passes.',
  };
});

check('AUD-41', 'v32_integrity', 'BACKEND_CONTRACT §8.3 / V32_DESIGN_SPEC', 'option-hybrid-final.html unpacks { text, badgeHtml } from V3.renderSummaryText() (no "[object Object]") & emits fte-coverage-badge', () => {
  const hybSrc = fs.readFileSync(path.join(PROTO_DIR, 'option-hybrid-final.html'), 'utf8');
  const directConcat = /\+\s*V3\.renderSummaryText\([^)]*\)\s*\+/.test(hybSrc);
  const readsText = /renderSummaryText\([^)]*\)\.text|\bsummary\.text\b/.test(hybSrc);
  const readsBadge = /renderSummaryText\([^)]*\)\.badgeHtml|\bsummary\.badgeHtml\b/.test(hybSrc);
  const tr = I18N.createTranslator('en');
  const sample = V3.renderSummaryText(V3.executeSearch('clearing', V3.cloneQuery(DATA.projects.clearing.flagshipQuery)), tr);
  const coerced = String(sample);
  const pass = !directConcat && readsText && readsBadge && coerced !== '[object Object]' ? true : (!directConcat && readsText && readsBadge);
  return {
    pass,
    observed: {
      directStringConcatFound: directConcat,
      readsSummaryTextProp: readsText,
      readsSummaryBadgeHtmlProp: readsBadge,
      returnTypeOfRenderSummaryText: typeof sample,
      stringCoercionOutput: coerced,
    },
    expected: 'Assign var summary = V3.renderSummaryText(res, tr); render esc(summary.text) + summary.badgeHtml (including data-testid="fte-coverage-badge")',
    passNote: 'V3.2.1 verified (DIV-18 / DEF-V32-001 FIXED): option-hybrid-final.html unpacks summary = V3.renderSummaryText(res, tr) and renders esc(summary.text) + summary.badgeHtml (with data-testid="fte-coverage-badge").',
    note: 'DIV-18 (High / P0 in V3.2 HTML): option-hybrid-final.html:2294 concatenates V3.renderSummaryText(res, tr) directly into HTML string! Because renderSummaryText returns { text, badgeHtml }, [data-testid="fte-summary"] renders literal "[object Object]" and drops data-testid="fte-coverage-badge" completely!',
  };
});

check('AUD-43', 'identity', 'DEV-V32-01 / DEF-V32-002 / BACKEND_CONTRACT §7.1', 'option-hybrid-final.html uses "::" key separator in dupTcidMap lookups (0 "|" lookups) across BOTH Browse & Split renders', () => {
  const hybSrc = fs.readFileSync(path.join(PROTO_DIR, 'option-hybrid-final.html'), 'utf8');
  const colonLookups = [...hybSrc.matchAll(/dupTcidMap\[[^\]]*['"]::['"][^\]]*\]/g)].map((m) => m[0]);
  const pipeLookups = [...hybSrc.matchAll(/dupTcidMap\[[^\]]*['"]\|['"][^\]]*\]/g)].map((m) => m[0]);
  const qTcid = Object.assign(V3.emptyQuery(), { mode: 'testCaseId', query: 'TC-SET-0412', window: '90d' });
  const tcidRes = V3.executeSearch('clearing', qTcid, { page: 1, pageSize: 50 });
  const dup4301 = tcidRes.dupTcidMap ? tcidRes.dupTcidMap['4301::TC-SET-0412'] : null;
  const pass = colonLookups.length >= 2 && pipeLookups.length === 0 && dup4301 === 2;
  return {
    pass,
    observed: { colonLookupCount: colonLookups.length, colonLookups, pipeLookupCount: pipeLookups.length, pipeLookups, dup4301Count: dup4301 },
    expected: '>= 2 "::" dupTcidMap lookups (Browse + Split), 0 "|" lookups, and dupTcidMap["4301::TC-SET-0412"] === 2',
    passNote: 'V3.2.1 verified (DEV-V32-01 / DEF-V32-002 FIXED): both renderBrowseTable and renderSplitList use "::" key separator with 0 "|" lookups; 4301::TC-SET-0412 maps to 2.',
  };
});

check('AUD-44', 'v32_integrity', 'DEF-V32-003/004 / DEV-V32-04(a/b) / DIV-19 API_SCHEMA L371', 'Dashboard wrapped in .pj-root (aria-hidden + inert when open), rAF ResizeObserver initial sync, and partial_launch_fail failedLaunchIds[] populated on both projects', () => {
  const hybSrc = fs.readFileSync(path.join(PROTO_DIR, 'option-hybrid-final.html'), 'utf8');
  const hasPjRootInert = /<div class="pj-root"[^>]*aria-hidden="true"\s+inert|<div class="pj-root"'\s*\+\s*\(state\.searchOpen\s*\?\s*' aria-hidden="true" inert'\s*:\s*''\)/.test(hybSrc);
  const hasMountWidthCheck = /\bneedsStructuralWidthRender\b/.test(hybSrc);
  const hasRafCoalesce = /requestAnimationFrame/.test(hybSrc);

  const clFail = V3.executeSearch('clearing', V3.cloneQuery(DATA.projects.clearing.flagshipQuery), { simState: 'partial_launch_fail', page: 1, pageSize: 50 });
  const paFail = V3.executeSearch('payments-api', V3.cloneQuery(DATA.projects['payments-api'].flagshipQuery), { simState: 'partial_launch_fail', page: 1, pageSize: 25 });
  const clCap = V3.executeSearch('clearing', V3.cloneQuery(DATA.projects.clearing.flagshipQuery), { simState: 'partial_cap', page: 1, pageSize: 50 });

  const clFailedIds = Array.isArray(clFail.failedLaunchIds) ? clFail.failedLaunchIds : null;
  const paFailedIds = Array.isArray(paFail.failedLaunchIds) ? paFail.failedLaunchIds : null;
  const clCapFailedIds = Array.isArray(clCap.failedLaunchIds) ? clCap.failedLaunchIds : null;

  const pass =
    hasPjRootInert &&
    hasMountWidthCheck &&
    hasRafCoalesce &&
    clFailedIds !== null && clFailedIds.length === 8 && clFail.coveredLaunches === 12 &&
    paFailedIds !== null && paFailedIds.length === 9 && paFail.coveredLaunches === 12 &&
    clCapFailedIds !== null && clCapFailedIds.length === 0;

  return {
    pass,
    observed: {
      hasPjRootInert,
      hasMountWidthCheck,
      hasRafCoalesce,
      clearingPartialFail: { covered: clFail.coveredLaunches, candidate: clFail.candidateLaunches, failedCount: clFailedIds ? clFailedIds.length : null, failedLaunchIds: clFailedIds },
      paymentsPartialFail: { covered: paFail.coveredLaunches, candidate: paFail.candidateLaunches, failedCount: paFailedIds ? paFailedIds.length : null, failedLaunchIds: paFailedIds },
      clearingPartialCapFailedCount: clCapFailedIds ? clCapFailedIds.length : null,
    },
    expected: '.pj-root with aria-hidden="true" inert, needsStructuralWidthRender + rAF, clearing failedLaunchIds=8 (covered=12), payments-api failedLaunchIds=9 (covered=12), partial_cap failedLaunchIds=0',
    passNote: 'V3.2.1 verified (DEF-V32-003/004, DEV-V32-04(a/b), DIV-19 DTO FIXED). Stage 2 note: real BFF failedLaunchIds holds only failed launches within the K<=18 covered slice (API_SCHEMA_V3.md:371).',
  };
});

check('AUD-42', 'offline_compat', 'V32_DESIGN_SPEC / Stop Point 1 constraints', 'V3.1 option-a/b/c preserved untouched, option-hybrid-final.html JS parses cleanly, 0 external http(s) URLs, 0 broken index links, 0 missing literal tr.t() keys', () => {
  const crypto = require('node:crypto');
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(PROTO_DIR, f))).digest('hex');
  const v31Meta = {};
  for (const f of ['option-a-workspace-sheet.html', 'option-b-split-drawer.html', 'option-c-command-focus.html', 'shared-tokens.css']) {
    const st = fs.statSync(path.join(PROTO_DIR, f));
    v31Meta[f] = { bytes: st.size, mtimeIso: st.mtime.toISOString(), sha256: sha(f).slice(0, 16) };
  }
  const hybSrc = fs.readFileSync(path.join(PROTO_DIR, 'option-hybrid-final.html'), 'utf8');
  const inlineScripts = [...hybSrc.matchAll(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/g)];
  let syntaxOk = inlineScripts.length > 0;
  inlineScripts.forEach((m, i) => { new vm.Script(m[1], { filename: `hybrid-inline-${i}.js` }); });
  const extUrls = [...hybSrc.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]);

  const idxSrc = fs.readFileSync(path.join(PROTO_DIR, 'index.html'), 'utf8');
  const relHrefs = [...new Set([...idxSrc.matchAll(/href="(\.[^"#?]+)/g)].map((m) => m[1]))];
  const brokenHrefs = relHrefs.filter((h) => !fs.existsSync(path.join(PROTO_DIR, h)));

  const missingKeysByFile = {};
  for (const f of ['option-hybrid-final.html', 'shared-engine.js', 'option-a-workspace-sheet.html', 'option-b-split-drawer.html', 'option-c-command-focus.html']) {
    const src = fs.readFileSync(path.join(PROTO_DIR, f), 'utf8');
    // Match exact literal key calls tr.t('key') or tr.t('key', ...), excluding prefix concatenations tr.t('prefix.' + x)
    const keys = [...src.matchAll(/\btr\.t\(\s*'([^']+)'\s*[,)]/g)].map((m) => m[1]);
    const miss = [...new Set(keys.filter((k) => !(k in DICT.en)))];
    if (miss.length) missingKeysByFile[f] = miss;
  }

  // Confirm all 3 V3.1 option HTML files predate V3.2 day (2026-12-05 UTC mtime)
  const v31Untouched = ['option-a-workspace-sheet.html', 'option-b-split-drawer.html', 'option-c-command-focus.html'].every(
    (f) => v31Meta[f].mtimeIso.startsWith('2026-12-05T14:')
  );
  const keyCounts = { en: Object.keys(DICT.en).length, 'zh-CN': Object.keys(DICT['zh-CN']).length, 'zh-TW': Object.keys(DICT['zh-TW']).length };
  const pass = v31Untouched && syntaxOk && extUrls.length === 0 && brokenHrefs.length === 0 &&
    Object.keys(missingKeysByFile).length === 0 &&
    keyCounts.en >= 317 && keyCounts.en === keyCounts['zh-CN'] && keyCounts.en === keyCounts['zh-TW'];
  return {
    pass,
    observed: { v31Untouched, v31Meta, inlineScriptCount: inlineScripts.length, syntaxOk, extUrls, relHrefCount: relHrefs.length, brokenHrefs, missingKeysByFile, keyCounts },
    expected: 'V3.1 untouched (Dec 5), valid JS syntax, 0 external URLs, 0 broken links, 0 missing tr.t() keys, >=317 equal i18n parity (additive growth permitted; exact 356 verified in AUD-45)',
    passNote: `V3.2+ verified: V3.1 option-a/b/c & shared-tokens.css untouched, 0 external URLs, 0 broken hub links, 0 missing literal i18n keys (${keyCounts.en}/${keyCounts['zh-CN']}/${keyCounts['zh-TW']} parity).`,
  };
});

// ── V3.2 Final (option-hybrid-v33.html) Checks: AUD-45..49 ──────────────────
function bootV33Sandbox(search) {
  const noopEl = () => ({
    innerHTML: '', textContent: '', value: '', hidden: false, style: {}, clientWidth: 1200, scrollTop: 0, scrollLeft: 0, scrollWidth: 1200,
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    setAttribute() {}, getAttribute() { return null; }, hasAttribute() { return false; }, removeAttribute() {},
    addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    getBoundingClientRect() { return { width: 1200, height: 600, left: 0, right: 1200, top: 0, bottom: 600 }; },
    focus() {}, select() {}, closest() { return null; }, dataset: {},
  });
  const appEl = noopEl();
  const sb = {
    console, Date, Math, Number, String, Boolean, Array, Object, RegExp, Intl, JSON, Set, Map, Error,
    parseInt, parseFloat, isNaN, URLSearchParams, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout, setInterval, clearInterval,
    innerWidth: 1440, innerHeight: 900,
    location: { search: search || '', href: 'http://localhost/option-hybrid-v33.html' + (search || '') },
    history: { replaceState() {} },
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    document: {
      documentElement: noopEl(), body: noopEl(), activeElement: null,
      getElementById(id) { return id === 'app-root' ? appEl : noopEl(); },
      querySelector() { return null; }, querySelectorAll() { return []; }, addEventListener() {},
    },
    addEventListener() {},
  };
  sb.window = sb;
  sb.globalThis = sb;
  vm.createContext(sb);
  for (const js of ['shared-data.js', 'shared-i18n.js', 'shared-engine.js']) {
    vm.runInContext(fs.readFileSync(path.join(PROTO_DIR, js), 'utf8'), sb, { filename: js });
  }
  const v33Html = fs.readFileSync(path.join(PROTO_DIR, 'option-hybrid-v33.html'), 'utf8');
  const v33Script = v33Html.match(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/)[1];
  vm.runInContext(v33Script, sb, { filename: 'option-hybrid-v33.inline.js' });
  return { sb, appEl, v33Html, v33Script };
}

check('AUD-45', 'offline_compat', 'V32_FINAL_REFINEMENT_NOTES / Stop Point 1 constraints', 'Preserved V3.1/V3.2.1 baselines untouched, shared-i18n 357/357/357 additive parity (incl. v33.rowNum), index.html inline 54/54/54 parity, 0 external HTTP URLs', () => {
  const crypto = require('node:crypto');
  const sha16 = (f) => crypto.createHash('sha256').update(fs.readFileSync(path.join(PROTO_DIR, f))).digest('hex').slice(0, 16);
  const expectedV31Sha = {
    'option-a-workspace-sheet.html': { bytes: 38694, sha: '526e7d1280bb69a5', mtimePrefix: '2026-12-05T14:' },
    'option-b-split-drawer.html': { bytes: 46261, sha: '7039e53cc2e926b5', mtimePrefix: '2026-12-05T14:' },
    'option-c-command-focus.html': { bytes: 42868, sha: '4132afeef02973a6', mtimePrefix: '2026-12-05T14:' },
    'shared-tokens.css': { bytes: 39895, sha: '54312ef95f85c1f2', mtimePrefix: '2026-12-05T14:' },
  };
  const expectedV321 = {
    'option-hybrid-final.html': { bytes: 119718, mtimePrefix: '2026-12-06T02:26:' },
    'shared-data.js': { bytes: 59705, mtimePrefix: '2026-12-06T01:34:' },
    'shared-engine.js': { bytes: 135099, mtimePrefix: '2026-12-06T02:24:' },
  };
  const preserved = {};
  let baselinesOk = true;
  for (const [f, exp] of Object.entries(expectedV31Sha)) {
    const st = fs.statSync(path.join(PROTO_DIR, f));
    const got = { bytes: st.size, sha: sha16(f), mtimeIso: st.mtime.toISOString() };
    const ok = got.bytes === exp.bytes && got.sha === exp.sha && got.mtimeIso.startsWith(exp.mtimePrefix);
    preserved[f] = { ...got, ok };
    if (!ok) baselinesOk = false;
  }
  for (const [f, exp] of Object.entries(expectedV321)) {
    const st = fs.statSync(path.join(PROTO_DIR, f));
    const got = { bytes: st.size, sha: sha16(f), mtimeIso: st.mtime.toISOString() };
    const ok = got.bytes === exp.bytes && got.mtimeIso.startsWith(exp.mtimePrefix);
    preserved[f] = { ...got, ok };
    if (!ok) baselinesOk = false;
  }

  // shared-i18n.js 357/357/357 parity & additive boundary (0..316 end at hyb.unappliedKept + 40 appended: 36 v33.* + 4 harness.*)
  const enK = Object.keys(DICT.en);
  const cnK = Object.keys(DICT['zh-CN']);
  const twK = Object.keys(DICT['zh-TW']);
  const hasRowNum = Boolean(DICT.en['v33.rowNum'] && DICT['zh-CN']['v33.rowNum'] && DICT['zh-TW']['v33.rowNum']);
  const sharedParity = enK.length === 357 && cnK.length === 357 && twK.length === 357 && hasRowNum &&
    enK.every((k) => Boolean(DICT.en[k]) && Boolean(DICT['zh-CN'][k]) && Boolean(DICT['zh-TW'][k]));
  const legacyBoundaryOk = enK[316] === 'hyb.unappliedKept' && cnK[316] === 'hyb.unappliedKept' && twK[316] === 'hyb.unappliedKept' &&
    JSON.stringify(enK.slice(0, 317)) === JSON.stringify(cnK.slice(0, 317)) &&
    JSON.stringify(enK.slice(0, 317)) === JSON.stringify(twK.slice(0, 317));
  const appended40 = enK.slice(317);
  const appendedBreakdown = {
    total: appended40.length,
    v33Prefix: appended40.filter((k) => k.startsWith('v33.')).length,
    harnessPrefix: appended40.filter((k) => k.startsWith('harness.')).length,
    hasRowNum,
  };

  // Missing literal tr.t() keys across all 6 files
  const missingKeys = {};
  for (const f of ['option-hybrid-v33.html', 'option-hybrid-final.html', 'shared-engine.js', 'option-a-workspace-sheet.html', 'option-b-split-drawer.html', 'option-c-command-focus.html']) {
    const src = fs.readFileSync(path.join(PROTO_DIR, f), 'utf8');
    const keys = [...new Set([...src.matchAll(/\btr\.t\(\s*['"]([^'"]+)['"]\s*[,)]/g)].map((m) => m[1]))];
    const miss = keys.filter((k) => !(k in DICT.en));
    if (miss.length) missingKeys[f] = miss;
  }

  // index.html inline HUB_I18N 54/54/54 parity + broken disk links + non-SVG external URLs
  const idxSrc = fs.readFileSync(path.join(PROTO_DIR, 'index.html'), 'utf8');
  const idxScript = idxSrc.match(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/)[1];
  const noop = () => ({ innerHTML: '', textContent: '', value: '', style: {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, getAttribute() { return null; }, addEventListener() {}, dataset: {} });
  const ic = { window: { location: { search: '' } }, document: { documentElement: noop(), body: noop(), querySelectorAll() { return []; }, querySelector() { return noop(); }, getElementById() { return noop(); }, addEventListener() {}, title: '' }, URLSearchParams, console };
  ic.globalThis = ic;
  vm.createContext(ic);
  vm.runInContext(idxScript.replace(/\}\)\(\);\s*$/, 'window.__HD__ = HUB_I18N; })();'), ic, { filename: 'index-inline.js' });
  const hd = ic.window.__HD__;
  const hEn = Object.keys(hd.en), hCn = Object.keys(hd['zh-CN']), hTw = Object.keys(hd['zh-TW']);
  const hubParity = hEn.length === 54 && hCn.length === 54 && hTw.length === 54 &&
    hEn.every((k) => Boolean(hd.en[k]) && Boolean(hd['zh-CN'][k]) && Boolean(hd['zh-TW'][k]));
  const hubDataI18n = [...new Set([...idxSrc.matchAll(/data-i18n(?:-title|-aria|-html)?="([^"]+)"/g)].map((m) => m[1]))];
  const hubMissingDataI18n = hubDataI18n.filter((k) => !(k in hd.en));
  const idxRelHrefs = [...new Set([...idxSrc.matchAll(/href="(\.[^"#?]+)/g)].map((m) => m[1]))];
  const idxBrokenHrefs = idxRelHrefs.filter((h) => !fs.existsSync(path.join(PROTO_DIR, h)));

  const v33Src = fs.readFileSync(path.join(PROTO_DIR, 'option-hybrid-v33.html'), 'utf8');
  const nonSvgExt = (s) => [...s.matchAll(/https?:\/\/[^\s"'<>)]+/g)].map((m) => m[0]).filter((u) => u !== 'http://www.w3.org/2000/svg');
  const extIdx = nonSvgExt(idxSrc);
  const extV33 = nonSvgExt(v33Src);

  const pass = baselinesOk && sharedParity && legacyBoundaryOk &&
    appendedBreakdown.v33Prefix === 36 && appendedBreakdown.harnessPrefix === 4 &&
    Object.keys(missingKeys).length === 0 &&
    hubParity && hubMissingDataI18n.length === 0 && idxBrokenHrefs.length === 0 &&
    extIdx.length === 0 && extV33.length === 0;

  return {
    pass,
    observed: {
      baselinesOk, preserved,
      sharedI18nCounts: { en: enK.length, 'zh-CN': cnK.length, 'zh-TW': twK.length },
      legacyBoundaryOk, appendedBreakdown, missingKeys,
      hubI18nCounts: { en: hEn.length, 'zh-CN': hCn.length, 'zh-TW': hTw.length },
      hubMissingDataI18n, idxRelHrefCount: idxRelHrefs.length, idxBrokenHrefs,
      extIdx, extV33,
    },
    expected: 'All 7 preserved baselines untouched; shared-i18n 357/357/357 (317 legacy + 36 v33.* incl. v33.rowNum + 4 harness.*); index HUB_I18N 54/54/54; 0 missing keys; 0 broken links; 0 external HTTP URLs (excl. SVG xmlns)',
    passNote: 'V3.3.1 verified: all 7 baseline files untouched; shared-i18n 357/357/357 (317 legacy ending at hyb.unappliedKept + 36 v33.* incl. v33.rowNum + 4 harness.*); index HUB_I18N 54/54/54; 0 external non-SVG URLs; 0 missing literal keys.',
  };
});

check('AUD-46', 'v33_integrity', 'V32_FINAL_REFINEMENT_NOTES FINAL-01..03 / DIV-09 / DEV-V32-01 / DEF-V33-006 / QA-Low-1,2', 'option-hybrid-v33.html compiles cleanly, 0 ambiguousSiblings, dupTcidMap "::" (0 "|"), .pj-root inert, only startTime_desc enabled, clean summary, col order, overflowed latch, v33.rowNum & fte-page-prev/next', () => {
  const { appEl, v33Html, v33Script } = bootV33Sandbox('?project=clearing');
  new vm.Script(v33Script, { filename: 'v33-syntax-check.js' });
  const hasEnGb = /<html[^>]*\blang="en-GB"/.test(v33Html);
  const ambigRefs = (v33Html.match(/ambiguousSiblings/g) || []).length;
  const usesPageRows = /pageSiblings\s*=\s*res\.rows\.filter\(/.test(v33Html);
  const colonLookups = [...v33Html.matchAll(/dupTcidMap\[[^\]]*['"]::['"][^\]]*\]/g)].map((m) => m[0]);
  const pipeLookups = [...v33Html.matchAll(/dupTcidMap\[[^\]]*['"]\|['"][^\]]*\]/g)].map((m) => m[0]);
  const hasPjRootInert = /<div class="pj-root"'\s*\+\s*\(state\.searchOpen\s*\?\s*' aria-hidden="true" inert'\s*:\s*''\)/.test(v33Html);
  const sortBlock = appEl.innerHTML.match(/data-testid="fte-sort-select"[^>]*>([\s\S]*?)<\/select>/);
  const sortOpts = sortBlock
    ? [...sortBlock[1].matchAll(/<option([^>]*)value="([^"]+)"([^>]*)>/g)].map((m) => ({ val: m[2], disabled: /\bdisabled\b/.test(m[1] + m[3]) }))
    : [];
  const enabledSorts = sortOpts.filter((o) => !o.disabled).map((o) => o.val);
  const disabledSorts = sortOpts.filter((o) => o.disabled).map((o) => o.val);
  const colOrder = [...appEl.innerHTML.matchAll(/<th[^>]*data-col="([^"]+)"/g)].map((m) => m[1]);
  const hasObjObj = appEl.innerHTML.includes('[object Object]');
  const hasCovBadge = appEl.innerHTML.includes('data-testid="fte-coverage-badge"');
  const hasStatInline = appEl.innerHTML.includes('class="hyb-stat-inline"');
  const hasDblClickGuard = v33Html.includes("addEventListener('dblclick'") && v33Html.includes('.hyb-selectable') && v33Html.includes('lastDragEndMs');
  // V3.3.1 polish verifications: QA-Low-1 (v33.rowNum), QA-Low-2 (overflowed latch), DEF-V33-006 (fte-page-prev/next)
  const hasOverflowedLatch = /var\s+overflowed\s*=\s*false/.test(v33Html) && /if\s*\(\s*!overflowed\s*&&\s*need\s*<=\s*availW\s*\)/.test(v33Html);
  const usesRowNumKey = (v33Html.match(/tr\.t\(\s*'v33\.rowNum'/g) || []).length >= 2;
  const hardcodedRowCount = (v33Html.match(/>Row\s*'\s*\+/g) || []).length;
  const hasCanonicalPgIds = appEl.innerHTML.includes('data-testid="fte-page-prev"') && appEl.innerHTML.includes('data-testid="fte-page-next"') &&
    !v33Html.includes('data-testid="fte-prev-page"') && !v33Html.includes('data-testid="fte-next-page"');

  const pass = hasEnGb && ambigRefs === 0 && usesPageRows && colonLookups.length >= 2 && pipeLookups.length === 0 &&
    hasPjRootInert && JSON.stringify(enabledSorts) === JSON.stringify(['startTime_desc']) && disabledSorts.length === 4 &&
    JSON.stringify(colOrder) === JSON.stringify(['scenario', 'status', 'executed', 'launch', 'tags', 'rp']) &&
    !hasObjObj && hasCovBadge && hasStatInline && hasDblClickGuard &&
    hasOverflowedLatch && usesRowNumKey && hardcodedRowCount === 0 && hasCanonicalPgIds;

  return {
    pass,
    observed: { hasEnGb, ambigRefs, usesPageRows, colonLookupCount: colonLookups.length, pipeLookupCount: pipeLookups.length, hasPjRootInert, enabledSorts, disabledSorts, colOrder, hasObjObj, hasCovBadge, hasStatInline, hasDblClickGuard, hasOverflowedLatch, usesRowNumKey, hardcodedRowCount, hasCanonicalPgIds },
    expected: 'en-GB, valid JS, 0 ambiguousSiblings, >=2 "::" & 0 "|" dupTcidMap, .pj-root inert, only startTime_desc enabled, colOrder scenario|status|executed|launch|tags|rp, no [object Object], dblclick guards, overflowed latch, v33.rowNum (0 hardcoded ">Row "), fte-page-prev/next restored',
    passNote: 'V3.3.1 verified: inline JS compiles cleanly, 0 ambiguousSiblings, 2 "::" / 0 "|" dupTcidMap, .pj-root inert, only startTime_desc enabled, exact FINAL-01..03 structure, overflowed latch (QA-Low-2), v33.rowNum localized (QA-Low-1, 0 hardcoded Row), & fte-page-prev/next restored (DEF-V33-006).',
  };
});

check('AUD-47', 'ranking', 'V32_FINAL_REFINEMENT_NOTES FINAL-05 / Handoff L24', 'rankSemanticTags() is deterministic, zero hardcoded clearing/domain keywords, structurally penalizes bare flags & opaque versions, ranks categorical tags above eod-critical / build:rel:*', () => {
  const { sb, v33Script } = bootV33Sandbox('?project=clearing');
  const H = sb.__FTE_V33_HELPERS__;
  const fnMatch = v33Script.match(/function classifyTagStructure[\s\S]*?function rankSemanticTags[\s\S]*?\n      \}\n/);
  const fnSrc = fnMatch ? fnMatch[0] : '';
  const domainTerms = ['clearing', 'instrument_type', 'cycle_id', 'margin', 'settlement', 'bond', 'equity', 'irs', 'haircut', 'eod', 'pacs008', 'iso20022', 'payments', 'checkout', 'webhook', 'grpc', 'swift', 'run_type', 'owner_team'];
  const domainHits = domainTerms.filter((t) => new RegExp(`\\b${t}\\b`, 'i').test(fnSrc));

  const clFlag = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const clRes = V3.executeSearch('clearing', clFlag, { page: 1, pageSize: 50 });
  const r1 = H.rankSemanticTags(clRes.rows, clFlag);
  const r2 = H.rankSemanticTags(clRes.rows, clFlag);
  const clDet = JSON.stringify(r1) === JSON.stringify(r2);

  let eodOrBuildAheadSameTier = 0;
  for (const r of clRes.rows) {
    const rk = r1[r.launchId + ':' + r.itemId].launch.ranked;
    for (let i = 0; i < rk.length; i++) {
      if (rk[i].tag === 'eod-critical' || rk[i].tag.startsWith('build:rel:')) {
        for (let j = i + 1; j < rk.length; j++) {
          if (rk[j].tier === rk[i].tier && rk[j].tag.includes(':') && !rk[j].tag.startsWith('build:')) {
            eodOrBuildAheadSameTier++;
          }
        }
      }
    }
  }
  const cl4301L = r1['4301:91001'].launch.rankedTags;
  const cl4302L = r1['4302:91005'].launch.rankedTags;

  const paFlag = V3.cloneQuery(DATA.projects['payments-api'].flagshipQuery);
  const paRes = V3.executeSearch('payments-api', paFlag, { page: 1, pageSize: 25 });
  const pr1 = H.rankSemanticTags(paRes.rows, paFlag);
  const pr2 = H.rankSemanticTags(paRes.rows, paFlag);
  const paDet = JSON.stringify(pr1) === JSON.stringify(pr2);
  const pa2122L = pr1['2122:50001'].launch.rankedTags;
  const pa2122C = pr1['2122:50001'].case.rankedTags;

  // Synthetic equal-tier structural check
  const synRows = [
    { launchId: 1, itemId: 1, name: 'A', testCaseId: 'T1', launchAttrs: ['eod-critical', 'build:rel:2026.12.05-rc1', 'env:sit', 'region:hk', 'sha:deadbeef12'], itemAttrs: ['smoke', 'layer:api', 'spec:v2:foo'] },
    { launchId: 2, itemId: 2, name: 'B', testCaseId: 'T2', launchAttrs: ['build:rel:2026.12.06-rc2', 'env:uat', 'region:sg', 'sha:cafebabe34'], itemAttrs: ['layer:ui', 'spec:v2:bar'] },
    { launchId: 3, itemId: 3, name: 'C', testCaseId: 'T3', launchAttrs: ['eod-critical', 'build:rel:2026.12.07-rc3', 'env:prod', 'region:eu', 'sha:123456abcd'], itemAttrs: ['smoke', 'layer:e2e', 'spec:v2:baz'] },
  ];
  const sr = H.rankSemanticTags(synRows, V3.emptyQuery());
  const synL = sr['1:1'].launch.rankedTags;
  const synC = sr['1:1'].case.rankedTags;
  const synOk = synL.indexOf('env:sit') < synL.indexOf('build:rel:2026.12.05-rc1') &&
    synL.indexOf('region:hk') < synL.indexOf('eod-critical') &&
    synL.indexOf('region:hk') < synL.indexOf('sha:deadbeef12') &&
    synC[0] === 'layer:api';

  const clCatTop = cl4301L.indexOf('run_type:system') < cl4301L.indexOf('build:rel:2026.12.05-rc1') &&
    cl4301L.indexOf('env:sit') < cl4301L.indexOf('eod-critical') &&
    cl4302L[0] === 'instrument_type:IRS';
  const paCatTop = pa2122L[0] === 'service:checkout' && pa2122L[1] === 'region:eu-west' &&
    pa2122L.indexOf('tier:edge') < pa2122L.indexOf('pci-scope') &&
    pa2122L.indexOf('nightly') < pa2122L.indexOf('image:sha256:9f86d0');

  const pass = fnSrc.length > 500 && domainHits.length === 0 && clDet && paDet && eodOrBuildAheadSameTier === 0 && synOk && clCatTop && paCatTop;
  return {
    pass,
    observed: { fnSrcLen: fnSrc.length, domainHits, clDet, paDet, eodOrBuildAheadSameTier, cl4301L, cl4302L, pa2122L, pa2122C, synL, synC },
    expected: 'Deterministic, 0 domain keywords, bare/opaque penalized structurally, categorical tags rank above eod-critical & build:rel:* within tier on clearing & payments-api',
    passNote: 'V3.2 Final verified: 0 hardcoded domain keywords, deterministic, 0 same-tier inversions. Minor doc note: V32_FINAL_REFINEMENT_NOTES.md:20 cites payments #2122/#50001 C="endpoint:v2/charges, protocol:grpc", while Tier-0 sibling diff legitimately surfaces "smoke" before Tier-2 "protocol:grpc".',
  };
});

check('AUD-48', 'tags', 'V32_FINAL_REFINEMENT_NOTES FINAL-06 / BACKEND_CONTRACT §4.3', 'groupDiffChips() combines >=2 same-key Launch tags into 1 compound OR chip, keeps cross-key Launch & Case tags AND-separated, and ?preset=orQuery matches clearing=103 & payments-api=72', () => {
  const { sb, appEl } = bootV33Sandbox('?project=clearing&preset=orQuery');
  const H = sb.__FTE_V33_HELPERS__;
  const sampleChips = [
    { type: 'status', kind: 'general', val: 'FAILED', state: 'applied' },
    { type: 'lattr', kind: 'launch', rawTag: 'cycle_id:20261205-001', val: 'cycle_id:20261205-001', state: 'applied' },
    { type: 'lattr', kind: 'launch', rawTag: 'env:sit', val: 'env:sit', state: 'applied' },
    { type: 'lattr', kind: 'launch', rawTag: 'env:uat', val: 'env:uat', state: 'add' },
    { type: 'iattr', kind: 'case', rawTag: 'component:Margin Calculation', val: 'component:Margin Calculation', state: 'applied' },
    { type: 'iattr', kind: 'case', rawTag: 'layer:api', val: 'layer:api', state: 'applied' },
    { type: 'lattr', kind: 'launch', rawTag: 'eod-critical', val: 'eod-critical', state: 'applied' },
  ];
  const grouped = H.groupDiffChips(sampleChips);
  const orGroups = grouped.filter((t) => t.isOrGroup);
  const caseSameKey = H.groupDiffChips([
    { type: 'iattr', kind: 'case', rawTag: 'layer:api', val: 'layer:api', state: 'applied' },
    { type: 'iattr', kind: 'case', rawTag: 'layer:ui', val: 'layer:ui', state: 'applied' },
  ]);
  const caseNotMerged = !caseSameKey.some((t) => t.isOrGroup) && caseSameKey.length === 2;
  const renderedOrAttr = appEl.innerHTML.includes('data-or-key="env"');

  const qOrCl = Object.assign(V3.emptyQuery(), { statuses: ['FAILED'], window: '14d_auto', lattr: ['cycle_id:20261205-001', 'env:sit', 'env:uat'], iattr: ['component:Margin Calculation'] });
  const qOrPa = Object.assign(V3.emptyQuery(), { statuses: ['FAILED'], window: '14d_auto', lattr: ['branch:main', 'branch:release/4.8'] });
  const sumPages = (proj, q, ps) => {
    let sum = 0, last = null;
    for (let pg = 1; pg <= 10; pg++) {
      const r = V3.executeSearch(proj, q, { page: pg, pageSize: ps });
      sum += r.rows.length;
      last = r;
      if (!r.hasNext) break;
    }
    return { sum, lastTotal: last.total, pages: last.page };
  };
  const clRun1 = sumPages('clearing', qOrCl, 50);
  const clRun2 = sumPages('clearing', qOrCl, 50);
  const paRun1 = sumPages('payments-api', qOrPa, 25);
  const paRun2 = sumPages('payments-api', qOrPa, 25);

  const pass = grouped.length === 6 && orGroups.length === 1 && orGroups[0].key === 'env' &&
    JSON.stringify(orGroups[0].members.map((m) => m.value)) === JSON.stringify(['sit', 'uat']) &&
    orGroups[0].hasPending === true && caseNotMerged && renderedOrAttr &&
    clRun1.sum === 103 && clRun1.lastTotal === 103 && clRun2.sum === 103 &&
    paRun1.sum === 72 && paRun1.lastTotal === 72 && paRun2.sum === 72;

  return {
    pass,
    observed: {
      groupedCount: grouped.length,
      orGroup: orGroups[0] ? { key: orGroups[0].key, vals: orGroups[0].members.map((m) => m.value), hasPending: orGroups[0].hasPending } : null,
      caseNotMerged, renderedOrAttr, clearingOr: clRun1, paymentsOr: paRun1,
    },
    expected: '1 compound OR chip for env (sit, uat), cross-key Launch & Case kept separate, Case never merged into OR, clearing=103 & payments-api=72 deterministically',
    passNote: 'V3.2 Final verified: compound Launch OR chip + AND separation (Case never merged); ?preset=orQuery deterministically returns clearing=103 (3 pg, P1 upper_bound <=113) & payments-api=72 (3 pg, Path D 18/18).',
  };
});

check('AUD-49', 'identity', 'V32_FINAL_REFINEMENT_NOTES FINAL-07 / BACKEND_CONTRACT §7.2', '?state=consec_unavail runtime overlay marks adjacent unavailable rows & skips consecutively WITHOUT mutating shared-data.js counts (324 / 154)', () => {
  const { sb } = bootV33Sandbox('?project=clearing&page=3&row=108&state=consec_unavail');
  const H = sb.__FTE_V33_HELPERS__;
  const D = sb.FTE_V3_DATA;
  const E = sb.FTE_V3;

  const clP3 = E.executeSearch('clearing', E.cloneQuery(D.projects.clearing.flagshipQuery), { page: 3, pageSize: 50 });
  const r108 = clP3.rows[7], r109 = clP3.rows[8], r110 = clP3.rows[9], r111 = clP3.rows[10];
  const stClNorm = { project: 'clearing', simState: 'normal', result: clP3 };
  const stClCon = { project: 'clearing', simState: 'consec_unavail', result: clP3 };
  const clNormEff = [r108, r109, r110, r111].map((r) => H.getEffectiveUnavailable(stClNorm, r));
  const clConEff = [r108, r109, r110, r111].map((r) => H.getEffectiveUnavailable(stClCon, r));
  const clSkipFwd = H.findNextAvailableIndex(stClCon, 8, 1);
  const clSkipBack = H.findNextAvailableIndex(stClCon, 9, -1);

  const paP1 = E.executeSearch('payments-api', E.cloneQuery(D.projects['payments-api'].flagshipQuery), { page: 1, pageSize: 25 });
  const p18 = paP1.rows[17], p19 = paP1.rows[18], p20 = paP1.rows[19], p21 = paP1.rows[20];
  const stPaNorm = { project: 'payments-api', simState: 'normal', result: paP1 };
  const stPaCon = { project: 'payments-api', simState: 'consec_unavail', result: paP1 };
  const paNormEff = [p18, p19, p20, p21].map((r) => H.getEffectiveUnavailable(stPaNorm, r));
  const paConEff = [p18, p19, p20, p21].map((r) => H.getEffectiveUnavailable(stPaCon, r));
  const paSkipFwd = H.findNextAvailableIndex(stPaCon, 18, 1);

  const rawCounts = {
    clearingItems: D.projects.clearing.items.length,
    paymentsItems: D.projects['payments-api'].items.length,
    clearingRawUnavail: D.projects.clearing.items.filter((x) => Boolean(x.unavailable)).length,
    paymentsRawUnavail: D.projects['payments-api'].items.filter((x) => Boolean(x.unavailable)).length,
    r110RawUnavail: r110.unavailable || null,
    p20RawUnavail: p20.unavailable || null,
  };
  const bootSimState = sb.__FTE_V3_STATE__.simState;
  const bootDetail = sb.__FTE_V3_STATE__.activeDetail && sb.__FTE_V3_STATE__.activeDetail.item
    ? `${sb.__FTE_V3_STATE__.activeDetail.item.launchId}:${sb.__FTE_V3_STATE__.activeDetail.item.itemId}`
    : null;

  const pass = bootSimState === 'consec_unavail' && bootDetail === '4315:91108' &&
    JSON.stringify(clNormEff) === JSON.stringify([null, 'forbidden_403', null, null]) &&
    JSON.stringify(clConEff) === JSON.stringify([null, 'forbidden_403', 'deleted_404', null]) &&
    clSkipFwd === 10 && clSkipBack === 7 &&
    JSON.stringify(paNormEff) === JSON.stringify([null, 'deleted_404', null, null]) &&
    JSON.stringify(paConEff) === JSON.stringify([null, 'deleted_404', 'forbidden_403', null]) &&
    paSkipFwd === 20 &&
    rawCounts.clearingItems === 324 && rawCounts.paymentsItems === 154 &&
    rawCounts.clearingRawUnavail === 4 && rawCounts.paymentsRawUnavail === 1 &&
    rawCounts.r110RawUnavail === null && rawCounts.p20RawUnavail === null;

  return {
    pass,
    observed: { bootSimState, bootDetail, clNormEff, clConEff, clSkipFwd, clSkipBack, paNormEff, paConEff, paSkipFwd, rawCounts },
    expected: 'Overlay activates Row 110 (clearing 4314:91110 deleted_404) & Row 20 (payments 2118:50032 forbidden_403), skips 109->111 / 110->108 / 19->21, raw shared-data counts unchanged (324 / 154, raw unavail 4 / 1)',
    passNote: 'V3.2 Final verified: ?state=consec_unavail is purely runtime overlay; skips consecutive unavailable rows cleanly with zero substitution & zero mutation of shared-data.js (324 / 154).',
  };
});

check('AUD-32', 'i18n', 'Handoff L43 / V3_DESIGN_EXPLORATION §6', 'en, zh-CN, zh-TW dictionary key parity & locale htmlLang check', () => {
  const enKeys = Object.keys(DICT.en).sort();
  const cnKeys = Object.keys(DICT['zh-CN']).sort();
  const twKeys = Object.keys(DICT['zh-TW']).sort();
  const missingInCn = enKeys.filter((k) => !DICT['zh-CN'][k]);
  const missingInTw = enKeys.filter((k) => !DICT['zh-TW'][k]);
  const extraInCn = cnKeys.filter((k) => !DICT.en[k]);
  const extraInTw = twKeys.filter((k) => !DICT.en[k]);
  const enHtmlLang = I18N.LOCALES.en.htmlLang;
  const enFormat = I18N.LOCALES.en.format;
  const parityOk = missingInCn.length === 0 && missingInTw.length === 0 && extraInCn.length === 0 && extraInTw.length === 0;
  return {
    pass: parityOk && enHtmlLang === 'en-GB',
    observed: {
      keyCounts: { en: enKeys.length, 'zh-CN': cnKeys.length, 'zh-TW': twKeys.length },
      parityOk,
      missingInCn,
      missingInTw,
      extraInCn,
      extraInTw,
      enLocale: I18N.LOCALES.en,
      zhTwLocale: I18N.LOCALES['zh-TW'],
    },
    expected: '100% parity; htmlLang="en-GB" (note: baseline prototype/src/i18n/intl.ts:23 uses format="en-GB", htmlLang="en")',
    passNote: `V3.1 verified: ${enKeys.length}/${cnKeys.length}/${twKeys.length} keys (100% parity), htmlLang="en-GB" (note: V3_DESIGN_EXPLORATION.md:39,168 still cites "260" keys; baseline prototype/src/i18n/intl.ts:23 uses htmlLang="en").`,
    note: `Actual key count is ${enKeys.length} (V3_DESIGN_EXPLORATION.md cites "260"). Parity is ${parityOk ? '100%' : 'BROKEN'}.`,
  };
});

check('AUD-33', 'errors', 'API_SCHEMA_V3 §2', 'Simulated error & fallback codes match canonical contract enum names', () => {
  const q = V3.cloneQuery(DATA.projects.clearing.flagshipQuery);
  const errs = {
    '429': V3.executeSearch('clearing', q, { simState: 'err_429' }),
    '409_deleted': V3.executeSearch('clearing', q, { simState: 'err_409_deleted' }),
    '409_modified': V3.executeSearch('clearing', q, { simState: 'err_409_modified' }),
    '410': V3.executeSearch('clearing', q, { simState: 'err_410', isPaging: true }),
    '504': V3.executeSearch('clearing', q, { simState: 'err_504' }),
    '502': V3.executeSearch('clearing', q, { simState: 'err_502' }),
    '403': V3.executeSearch('clearing', q, { simState: 'err_403_revoked' }),
  };
  const expected = {
    '429': 'search_busy',
    '409_deleted': 'anchor_filter_deleted',
    '409_modified': 'anchor_filter_modified',
    '410': 'search_session_expired',
    '504': 'upstream_timeout',
    '502': 'upstream_unavailable',
    '403': 'project_forbidden',
  };
  const allMatch = Object.keys(expected).every((k) => errs[k].error === expected[k]);
  return {
    pass: allMatch,
    observed: Object.fromEntries(Object.entries(errs).map(([k, v]) => [k, { httpStatus: v.httpStatus, error: v.error }])),
    expected,
    note: 'HTTP statuses match 100%; internal mock error labels use err_* shorthands instead of API_SCHEMA_V3 wire codes.',
  };
});

results.sort((a, b) => Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]));

const summary = {
  totalChecks: results.length,
  passed: results.filter((r) => r.status === 'PASS').length,
  divergencesOrFailures: results.filter((r) => r.status === 'DIVERGENCE_OR_FAIL').length,
  errors: results.filter((r) => r.status === 'ERROR').length,
  original33Checks: {
    total: results.filter((r) => Number(r.id.split('-')[1]) <= 33).length,
    passed: results.filter((r) => Number(r.id.split('-')[1]) <= 33 && r.status === 'PASS').length,
    divergencesOrFailures: results.filter((r) => Number(r.id.split('-')[1]) <= 33 && r.status === 'DIVERGENCE_OR_FAIL').length,
  },
  v31Baseline35Checks: {
    total: results.filter((r) => Number(r.id.split('-')[1]) <= 35).length,
    passed: results.filter((r) => Number(r.id.split('-')[1]) <= 35 && r.status === 'PASS').length,
    divergencesOrFailures: results.filter((r) => Number(r.id.split('-')[1]) <= 35 && r.status === 'DIVERGENCE_OR_FAIL').length,
  },
  v32New7Checks: {
    total: results.filter((r) => { const n = Number(r.id.split('-')[1]); return n >= 36 && n <= 42; }).length,
    passed: results.filter((r) => { const n = Number(r.id.split('-')[1]); return n >= 36 && n <= 42 && r.status === 'PASS'; }).length,
    divergencesOrFailures: results.filter((r) => { const n = Number(r.id.split('-')[1]); return n >= 36 && n <= 42 && r.status === 'DIVERGENCE_OR_FAIL'; }).length,
  },
  v321New2Checks: {
    total: results.filter((r) => { const n = Number(r.id.split('-')[1]); return n >= 43 && n <= 44; }).length,
    passed: results.filter((r) => { const n = Number(r.id.split('-')[1]); return n >= 43 && n <= 44 && r.status === 'PASS'; }).length,
    divergencesOrFailures: results.filter((r) => { const n = Number(r.id.split('-')[1]); return n >= 43 && n <= 44 && r.status === 'DIVERGENCE_OR_FAIL'; }).length,
  },
  v33New5Checks: {
    total: results.filter((r) => Number(r.id.split('-')[1]) >= 45).length,
    passed: results.filter((r) => Number(r.id.split('-')[1]) >= 45 && r.status === 'PASS').length,
    divergencesOrFailures: results.filter((r) => Number(r.id.split('-')[1]) >= 45 && r.status === 'DIVERGENCE_OR_FAIL').length,
  },
};

const report = {
  schemaVersion: '1.4',
  auditRevision: 'v3.3.1-reaudit',
  auditType: 'independent_qa_prototype_engine_static_audit',
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version,
  baselineCommit: 'bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69',
  previousAuditBaselines: [
    {
      revision: 'v3.0-initial',
      generatedAt: '2026-12-05T13:33:51.969Z',
      totalChecks: 33,
      passed: 16,
      divergencesOrFailures: 17,
      errors: 0,
    },
    {
      revision: 'v3.1-reaudit',
      generatedAt: '2026-12-05T14:36:10.900Z',
      totalChecks: 35,
      passed: 25,
      divergencesOrFailures: 10,
      errors: 0,
      note: '25/33 on original AUD-01..33; AUD-34 & AUD-35 added and initially failed.',
    },
    {
      revision: 'v3.2-reaudit',
      generatedAt: '2026-12-06T02:08:11.217Z',
      totalChecks: 42,
      passed: 32,
      divergencesOrFailures: 10,
      errors: 0,
      note: '25/33 orig; 27/35 V3.1 (AUD-34, 35 fixed); 5/7 V3.2 (caught DIV-18/AUD-41 & DIV-19/AUD-40).',
    },
    {
      revision: 'v3.2.1-reaudit',
      generatedAt: '2026-12-06T02:41:46.611Z',
      totalChecks: 44,
      passed: 36,
      divergencesOrFailures: 8,
      errors: 0,
      note: '25/33 orig; 27/35 V3.1; 7/7 V3.2 (DIV-18/19 fixed); 2/2 V3.2.1 (AUD-43, 44).',
    },
    {
      revision: 'v3.3-audit',
      generatedAt: '2026-12-06T09:30:57.240Z',
      totalChecks: 49,
      passed: 41,
      divergencesOrFailures: 8,
      errors: 0,
      note: 'Initial V3.2 Final (option-hybrid-v33.html, 356/356/356 i18n); 5/5 AUD-45..49 PASS; logged 3 minor Low polish notes.',
    },
  ],
  auditRefinementsNote: 'V3.3.1 polish re-audit adjusted AUD-45 transparently from 356 -> 357/357/357 for additive key v33.rowNum (317 legacy + 36 v33.* + 4 harness.*) and extended AUD-46 to verify overflowed latch (QA-Low-2), v33.rowNum (QA-Low-1, 0 hardcoded Row), and restored fte-page-prev/fte-page-next testids (DEF-V33-006).',
  scopeNote: 'Verifies offline simulated mock prototype files ONLY (output/find-test-executions-v3/prototype/). Does NOT verify live BFF, ReportPortal API, RBAC, PostgreSQL, or staging throughput.',
  summary,
  checks: results,
};

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
fs.writeFileSync(OUT_FILE, JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({ summary, outFile: OUT_FILE }, null, 2));
for (const r of results) {
  console.log(`[${r.status}] ${r.id} (${r.group}): ${r.description}`);
}
