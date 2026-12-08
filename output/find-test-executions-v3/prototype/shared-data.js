/*
 * Find Test Executions — V3 Deterministic Simulated Mock Dataset
 * 100% offline classic script (works cleanly on file:// and http://127.0.0.1).
 *
 * IMPORTANT DISCLOSURE:
 * All rows, launches, logs, and server coverage metadata (e.g. 540 candidate launches / 200 cap)
 * are DETERMINISTIC SIMULATED MOCK DATA for interactive UX prototyping only — NOT live service numbers.
 *
 * Simulated dataset capacity:
 * - clearing:     28 launches, 324 leaf executions (138 FAILED matching flagship cycle_id + Margin Calculation)
 * - payments-api: 23 launches, 154 leaf executions (zero clearing jargon; unconfigured anchor -> <=18 Path D)
 */
(function (global) {
  'use strict';

  // Anchor clock: 2026-12-05T12:00:00Z (matches project handoff date)
  var NOW_MS = Date.parse('2026-12-05T12:00:00Z');
  var DAY_MS = 86400000;
  var HOUR_MS = 3600000;
  var MIN_MS = 60000;

  function isoAt(ms) {
    return new Date(ms).toISOString();
  }

  // Deterministic LCG PRNG
  function makeRng(seed) {
    var s = seed >>> 0;
    return function () {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  function buildClearing() {
    var rng = makeRng(20261205);

    var launches = [
      // #4301 Shared System Test Launch (single large launch combining multiple components/instruments)
      {
        launchId: 4301,
        number: 4301,
        name: 'sys-test-shared-eod',
        shape: 'shared_system_launch',
        status: 'FAILED',
        mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 1 * HOUR_MS - 10 * MIN_MS),
        startMs: NOW_MS - 1 * HOUR_MS - 10 * MIN_MS,
        cohortRank: 1,
        excludedFromDashboard: false,
        exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:system', 'region:hk', 'build:rel:2026.12.05-rc1', 'eod-critical']
      },
      {
        launchId: 4302, number: 4302, name: 'sys-test-irs', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 1 * HOUR_MS - 35 * MIN_MS), startMs: NOW_MS - 1 * HOUR_MS - 35 * MIN_MS,
        cohortRank: 2, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'instrument_type:IRS', 'region:hk', 'build:rel:2026.12.05-rc1']
      },
      {
        launchId: 4303, number: 4303, name: 'sys-test-bond', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 2 * HOUR_MS - 5 * MIN_MS), startMs: NOW_MS - 2 * HOUR_MS - 5 * MIN_MS,
        cohortRank: 3, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'instrument_type:BOND', 'region:hk', 'eod-critical']
      },
      {
        launchId: 4304, number: 4304, name: 'sys-test-equity', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 2 * HOUR_MS - 40 * MIN_MS), startMs: NOW_MS - 2 * HOUR_MS - 40 * MIN_MS,
        cohortRank: 4, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:uat', 'run_type:regression', 'instrument_type:EQUITY', 'region:hk', 'canary-checked']
      },
      {
        launchId: 4305, number: 4305, name: 'sys-test-fx-spot', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 3 * HOUR_MS - 12 * MIN_MS), startMs: NOW_MS - 3 * HOUR_MS - 12 * MIN_MS,
        cohortRank: 5, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'instrument_type:FX_SPOT', 'region:sg']
      },
      {
        launchId: 4306, number: 4306, name: 'sys-test-fx-fwd', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 3 * HOUR_MS - 48 * MIN_MS), startMs: NOW_MS - 3 * HOUR_MS - 48 * MIN_MS,
        cohortRank: 6, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:uat', 'run_type:regression', 'instrument_type:FX_FWD', 'region:sg']
      },
      {
        launchId: 4307, number: 4307, name: 'sys-test-cds', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 4 * HOUR_MS - 22 * MIN_MS), startMs: NOW_MS - 4 * HOUR_MS - 22 * MIN_MS,
        cohortRank: 7, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:preprod', 'run_type:regression', 'instrument_type:CDS', 'region:hk', 'eod-critical']
      },
      {
        launchId: 4308, number: 4308, name: 'sys-test-repo', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 5 * HOUR_MS), startMs: NOW_MS - 5 * HOUR_MS,
        cohortRank: 8, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'instrument_type:REPO', 'region:hk']
      },
      {
        launchId: 4309, number: 4309, name: 'sys-test-margin-core', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 5 * HOUR_MS - 30 * MIN_MS), startMs: NOW_MS - 5 * HOUR_MS - 30 * MIN_MS,
        cohortRank: 9, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:preprod', 'run_type:system', 'instrument_type:IRS', 'region:hk', 'build:rel:2026.12.05-rc1']
      },
      {
        launchId: 4310, number: 4310, name: 'sys-test-margin-simm', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 6 * HOUR_MS - 15 * MIN_MS), startMs: NOW_MS - 6 * HOUR_MS - 15 * MIN_MS,
        cohortRank: 10, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:uat', 'run_type:system', 'instrument_type:FX_FWD', 'region:sg', 'eod-critical']
      },
      {
        launchId: 4311, number: 4311, name: 'sys-test-collateral-pool', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 7 * HOUR_MS), startMs: NOW_MS - 7 * HOUR_MS,
        cohortRank: 11, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'instrument_type:BOND', 'region:hk']
      },
      {
        launchId: 4312, number: 4312, name: 'sys-test-default-fund', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 7 * HOUR_MS - 42 * MIN_MS), startMs: NOW_MS - 7 * HOUR_MS - 42 * MIN_MS,
        cohortRank: 12, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:preprod', 'run_type:regression', 'instrument_type:IRS', 'region:hk']
      },
      {
        launchId: 4313, number: 4313, name: 'sys-test-cross-ccy-margin', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 8 * HOUR_MS - 18 * MIN_MS), startMs: NOW_MS - 8 * HOUR_MS - 18 * MIN_MS,
        cohortRank: 13, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:uat', 'run_type:regression', 'instrument_type:FX_SPOT', 'region:sg']
      },
      {
        launchId: 4314, number: 4314, name: 'sys-test-intraday-call', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 9 * HOUR_MS - 5 * MIN_MS), startMs: NOW_MS - 9 * HOUR_MS - 5 * MIN_MS,
        cohortRank: 14, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'instrument_type:EQUITY', 'region:hk']
      },
      {
        launchId: 4315, number: 4315, name: 'sys-test-stress-replay', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 10 * HOUR_MS - 10 * MIN_MS), startMs: NOW_MS - 10 * HOUR_MS - 10 * MIN_MS,
        cohortRank: 15, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:preprod', 'run_type:system', 'instrument_type:CDS', 'region:hk', 'canary-checked']
      },
      // Launch #4316 carries launch-level tag `component:Margin Calculation` (inherited trap test!)
      {
        launchId: 4316, number: 4316, name: 'sys-test-inherited-tag-probe', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 11 * HOUR_MS), startMs: NOW_MS - 11 * HOUR_MS,
        cohortRank: 16, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'component:Margin Calculation', 'region:hk']
      },
      {
        launchId: 4317, number: 4317, name: 'sys-test-settlement-batch', status: 'PASSED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 11 * HOUR_MS - 40 * MIN_MS), startMs: NOW_MS - 11 * HOUR_MS - 40 * MIN_MS,
        cohortRank: 17, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:preprod', 'run_type:regression', 'instrument_type:BOND', 'region:hk']
      },
      {
        launchId: 4318, number: 4318, name: 'sys-test-options-margin', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 12 * HOUR_MS - 20 * MIN_MS), startMs: NOW_MS - 12 * HOUR_MS - 20 * MIN_MS,
        cohortRank: 18, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261205-001', 'env:uat', 'run_type:regression', 'instrument_type:EQUITY', 'region:hk']
      },
      // Ad-hoc diagnostic launch (excluded from Dashboard governed pass-rate cohort)
      {
        launchId: 4295, number: 4295, name: 'adhoc-margin-hotfix-verify', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 4 * HOUR_MS - 5 * MIN_MS), startMs: NOW_MS - 4 * HOUR_MS - 5 * MIN_MS,
        cohortRank: 19, excludedFromDashboard: true, exclusionReason: 'adhoc',
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:adhoc', 'region:hk']
      },
      // Unmatched observed launch (excluded from Dashboard stream)
      {
        launchId: 4294, number: 4294, name: 'nightly-unmatched-probe', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 9 * HOUR_MS - 40 * MIN_MS), startMs: NOW_MS - 9 * HOUR_MS - 40 * MIN_MS,
        cohortRank: 20, excludedFromDashboard: true, exclusionReason: 'unmatched',
        attrs: ['cycle_id:20261205-001', 'env:sit', 'obs:unmatched', 'region:sg']
      },
      // INTERRUPTED launch (excluded by default unless user ticks "Include interrupted launches")
      {
        launchId: 4298, number: 4298, name: 'sys-test-margin-intraday-interrupted', status: 'INTERRUPTED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 2 * HOUR_MS - 18 * MIN_MS), startMs: NOW_MS - 2 * HOUR_MS - 18 * MIN_MS,
        cohortRank: 21, excludedFromDashboard: true, exclusionReason: 'interrupted',
        attrs: ['cycle_id:20261205-001', 'env:sit', 'run_type:regression', 'instrument_type:IRS', 'region:hk']
      },
      // Prior cycle 20261204-001
      {
        launchId: 4280, number: 4280, name: 'sys-test-shared-eod', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 1 * DAY_MS - 3 * HOUR_MS), startMs: NOW_MS - 1 * DAY_MS - 3 * HOUR_MS,
        cohortRank: 28, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261204-001', 'env:sit', 'run_type:system', 'region:hk', 'build:rel:2026.12.04-rc2']
      },
      {
        launchId: 4281, number: 4281, name: 'sys-test-irs', status: 'PASSED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 1 * DAY_MS - 5 * HOUR_MS), startMs: NOW_MS - 1 * DAY_MS - 5 * HOUR_MS,
        cohortRank: 29, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261204-001', 'env:uat', 'run_type:regression', 'instrument_type:IRS', 'region:hk']
      },
      {
        launchId: 4282, number: 4282, name: 'sys-test-bond', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 2 * DAY_MS - 4 * HOUR_MS), startMs: NOW_MS - 2 * DAY_MS - 4 * HOUR_MS,
        cohortRank: 34, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261204-001', 'env:sit', 'run_type:regression', 'instrument_type:BOND', 'region:hk']
      },
      {
        launchId: 4283, number: 4283, name: 'sys-test-settlement-batch', status: 'PASSED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 6 * DAY_MS - 2 * HOUR_MS), startMs: NOW_MS - 6 * DAY_MS - 2 * HOUR_MS,
        cohortRank: 61, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261129-001', 'env:preprod', 'run_type:regression', 'instrument_type:BOND', 'region:sg']
      },
      {
        launchId: 4270, number: 4270, name: 'sys-test-equity', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 19 * DAY_MS), startMs: NOW_MS - 19 * DAY_MS,
        cohortRank: 185, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261116-001', 'env:uat', 'run_type:regression', 'instrument_type:EQUITY', 'region:hk']
      },
      {
        launchId: 4255, number: 4255, name: 'sys-test-repo', status: 'PASSED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 25 * DAY_MS), startMs: NOW_MS - 25 * DAY_MS,
        cohortRank: 244, excludedFromDashboard: false, exclusionReason: null,
        attrs: ['cycle_id:20261110-001', 'env:sit', 'run_type:regression', 'instrument_type:REPO', 'region:hk']
      },
      // Historical launch (> 30d & > 400th run excluded from Dashboard cohort)
      {
        launchId: 3812, number: 3812, name: 'sys-test-legacy-october', status: 'FAILED', mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - 48 * DAY_MS), startMs: NOW_MS - 48 * DAY_MS,
        cohortRank: 438, excludedFromDashboard: true, exclusionReason: 'historical',
        attrs: ['cycle_id:20261018-001', 'env:preprod', 'run_type:system', 'instrument_type:IRS', 'region:hk', 'build:rel:2026.10.18-ga']
      }
    ];

    var launchById = {};
    launches.forEach(function (l) { launchById[l.launchId] = l; });

    var items = [];
    var marginTemplates = [
      'Calculate intraday variation margin call against member collateral pool',
      'Apply cross-currency FX haircut schedule to pledged sovereign bonds',
      'Enforce minimum transfer amount rounding on variation margin calls',
      'Validate portfolio margining cross-product offset cap enforcement',
      'Trigger real-time intraday margin breach alert above 15% jump',
      'Recalculate clearing member default fund waterfall contribution',
      'Verify ISDA SIMM delta sensitivity aggregation across tenor buckets',
      'Reconcile omnibus client sub-account initial margin segregation',
      'Compute wrong-way risk add-on for correlated sovereign collateral',
      'Apply liquidity concentration charge for oversized IRS positions',
      'Validate end-of-day initial margin recalculation after curve shift',
      'Reject stale yield curve snapshot during batch margin valuation',
      'Cap cross-currency basis spread shock under stressed market regime',
      'Verify margin surplus release after intraday cash top-up settles',
      'Generate margin call notification message (ISO 20022 colr.003)',
      'Handle zero-position house account during afternoon margin sweep',
      'Recompute vega margin charge following volatility surface refresh',
      'Enforce procyclicality floor on 10-day historical simulation VaR',
      'Split variation margin liability across multi-currency settlement accounts',
      'Verify grace-window expiry escalates unpaid margin deficit to risk ops'
    ];
    var otherTemplates = {
      'Settlement': [
        'Ingest SWIFT MT548 settlement status updates with idempotent replay',
        'Verify DvP Model 1 securities delivery against central bank cash finality',
        'Generate buy-in notice after T+2 settlement fail grace window expires',
        'Reconcile cash sweep settlement totals with central bank RTGS ledger',
        'Validate ISO 20022 sese.023 settlement instruction schema constraints',
        'Recycle failed partial settlement obligations into next-day batch'
      ],
      'Trade Novation': [
        'Novate bilateral cleared swap into CCP house and client legs',
        'Reject duplicate trade capture report with matching execution ID',
        'Validate clearing eligibility check for non-deliverable forward tenor',
        'Assign deterministic clearing trade identifier during peak burst'
      ],
      'Position Management': [
        'Reconcile net position snapshot against central securities depository',
        'Apply intraday position transfer between segregated member accounts',
        'Freeze continuous clearing cycle ledger at end-of-day cut-off sequence',
        'Roll expiring futures positions to next active quarterly contract'
      ],
      'Collateral': [
        'Substitute pledged corporate bond with eligible treasury bill',
        'Reject downgraded issuer collateral below minimum credit rating',
        'Accrue daily cash collateral interest using published overnight rate',
        'Sync tri-party collateral valuation feed before morning cut-off'
      ]
    };

    var defects = [
      { code: 'TO_INVESTIGATE', short: 'TI', label: 'To Investigate' },
      { code: 'PRODUCT_BUG', short: 'PB', label: 'Product Bug' },
      { code: 'AUTOMATION_BUG', short: 'AB', label: 'Automation Bug' },
      { code: 'SYSTEM_ISSUE', short: 'SI', label: 'System Issue' }
    ];
    var layers = ['api', 'batch', 'contract', 'ui'];
    var prios = ['p0', 'p1', 'p2'];
    var owners = ['risk-core', 'margin-eng', 'post-trade', 'settlement-ops'];

    var errorSamples = [
      [
        { level: 'INFO', offset: '00:00.112', msg: 'Loaded curve snapshot curve-hk-20261205T0830Z (412 nodes)' },
        { level: 'WARN', offset: '00:01.840', msg: 'FX basis spread HKD/USD shifted +14.2 bps vs previous run' },
        { level: 'ERROR', offset: '00:03.219', msg: 'AssertionError: Expected variation margin call 1,482,500.00 HKD but calculated 1,482,940.50 HKD (delta +440.50 > tolerance 0.01)' },
        { level: 'ERROR', offset: '00:03.221', msg: '  at MarginCallSteps.verifyVariationMargin(MarginCallSteps.java:184)\n  at ✽.the variation margin call equals expected schedule(classpath:features/clearing/margin_call.feature:67)' }
      ],
      [
        { level: 'INFO', offset: '00:00.088', msg: 'Posting ISO 20022 colr.003 batch payload (18 obligations)' },
        { level: 'WARN', offset: '00:02.410', msg: 'Retryable HTTP 503 from valuation-engine-02 after 2300ms' },
        { level: 'ERROR', offset: '00:05.902', msg: 'TimeoutException: Valuation batch job #88214 did not reach FINALISED state within 5000ms (last status: AGGREGATING)' },
        { level: 'ERROR', offset: '00:05.905', msg: '  at SimmValuationClient.awaitCompletion(SimmValuationClient.java:92)' }
      ],
      [
        { level: 'INFO', offset: '00:00.145', msg: 'Applying sovereign bond haircut schedule v2026.4 (tenor 10Y)' },
        { level: 'ERROR', offset: '00:01.674', msg: 'SchemaMismatchError: Haircut table missing cross-currency add-on entry for bucket CNH/GBP tier=2' },
        { level: 'ERROR', offset: '00:01.676', msg: '  at HaircutMatrixAssert.assertBucketPresent(HaircutMatrixAssert.java:118)' }
      ],
      [
        { level: 'INFO', offset: '00:00.064', msg: 'Evaluating omnibus account margin offset cap (max 65%)' },
        { level: 'ERROR', offset: '00:02.118', msg: 'RoundingError: Net offset ratio 0.65012 exceeded hard regulatory cap 0.65000 after HALF_EVEN rounding' }
      ]
    ];

    var longClearingLogs = [
      { level: 'INFO', offset: '00:00.018', msg: 'Scenario bootstrap: memberPool=CCP-HK-0042, valuationDate=2026-12-05, currency=HKD, batchId=vm-20261205-0830Z' },
      { level: 'INFO', offset: '00:00.114', msg: 'Loaded curve snapshot curve-hk-20261205T0830Z (412 nodes, source=market-data-gw-03, sha256=e8a14c70f3b2...)' },
      { level: 'INFO', offset: '00:00.392', msg: 'Ingested 128 active IRS legs + 14 sovereign collateral pledges from omnibus sub-ledger snapshot #991048' },
      { level: 'WARN', offset: '00:00.912', msg: 'FX basis spread HKD/USD shifted +14.2 bps vs prior run baseline (#4234); applying stressed cross-ccy haircut bucket=tier2' },
      { level: 'INFO', offset: '00:01.405', msg: 'POST https://valuation-engine.internal.example/api/v3/margin/variation/evaluate?mode=STRICT&rounding=HALF_EVEN&trace=tr-91001-att3' },
      { level: 'WARN', offset: '00:02.180', msg: 'Upstream node valuation-engine-02 returned slow ack (1,774 ms > soft SLO 1,000 ms); checksum=0x7f44a21c' },
      { level: 'INFO', offset: '00:02.640', msg: 'Received ISO 20022 colr.003.001.05 response payload (bytes=18,412, obligations=6, status=COMPUTED)' },
      { level: 'ERROR', offset: '00:03.219', msg: 'org.opentest4j.AssertionFailedError: Variation margin call mismatch for account=OMNIBUS-HK-0042-IRS (tolerance 0.01 HKD exceeded)' },
      { level: 'ERROR', offset: '00:03.220', msg: '  Expected : {"callAmount":"1482500.00","currency":"HKD","haircutAddOn":"64200.00","basisAdjustment":"12180.00","netRatio":"0.64810"}' },
      { level: 'ERROR', offset: '00:03.220', msg: '  Actual   : {"callAmount":"1482940.50","currency":"HKD","haircutAddOn":"64640.50","basisAdjustment":"12180.00","netRatio":"0.65012"}' },
      { level: 'ERROR', offset: '00:03.221', msg: '  Diff     : haircutAddOn delta=+440.50 HKD (unrounded bucket CNH/HKD tenor=10Y applied multiplier 1.031420 instead of schedule v2026.4 1.024560)' },
      { level: 'ERROR', offset: '00:03.222', msg: '  at com.example.qi.margin.assertions.MarginScheduleAssert.assertObligationMatches(MarginScheduleAssert.java:241)' },
      { level: 'ERROR', offset: '00:03.222', msg: '  at com.example.qi.margin.assertions.MarginScheduleAssert.verifyBatchObligations(MarginScheduleAssert.java:189)' },
      { level: 'ERROR', offset: '00:03.223', msg: '  at com.example.qi.margin.steps.MarginCallSteps.verifyVariationMargin(MarginCallSteps.java:184)' },
      { level: 'ERROR', offset: '00:03.223', msg: '  at java.base/jdk.internal.reflect.DirectMethodHandleAccessor.invoke(DirectMethodHandleAccessor.java:103)' },
      { level: 'ERROR', offset: '00:03.224', msg: '  at io.cucumber.java.Invoker.doInvoke(Invoker.java:66)' },
      { level: 'ERROR', offset: '00:03.224', msg: '  at io.cucumber.core.runner.TestStep.executeStep(TestStep.java:81)' },
      { level: 'ERROR', offset: '00:03.225', msg: '  at ✽.the variation margin call equals expected schedule v2026.4(classpath:features/clearing/margin_cycle.feature:67)' },
      { level: 'WARN', offset: '00:03.410', msg: 'Caused by: HaircutScheduleDriftWarning — cache key haircut:hk:20261205T0800Z served stale revision rev=19 (expected rev=20 published at 08:25:00Z)' },
      { level: 'INFO', offset: '00:03.690', msg: 'Prior retry summary: Attempt 1 FAILED (2.8s, delta=+440.50 HKD) · Attempt 2 FAILED (3.4s, delta=+440.50 HKD) — deterministic failure across all attempts' },
      { level: 'INFO', offset: '00:03.980', msg: 'Attached diagnostic XML artifact colr003-diff-91001.xml (view full attachment in native ReportPortal)' },
      { level: 'INFO', offset: '00:04.198', msg: 'Teardown complete: released synthetic collateral hold #H-408812 cleanly (0 orphan locks)' }
    ];

    // Helper to push a leaf execution
    function addItem(cfg) {
      var l = launchById[cfg.launchId];
      var itemId = cfg.itemId;
      var retries = cfg.retries || [];
      var retrySum = retries.reduce(function (acc, r) { return acc + r.durationMs; }, 0);
      var finalMs = cfg.durationMs;
      items.push({
        project: 'clearing',
        launchId: l.launchId,
        launchNumber: l.number,
        launchName: l.name,
        launchStatus: l.status,
        launchMode: l.mode,
        launchShape: l.shape || 'standard',
        launchStartMs: l.startMs,
        launchStartTime: l.startTime,
        launchAttrs: l.attrs.slice(),
        cohortRank: l.cohortRank,
        excludedFromDashboard: l.excludedFromDashboard,
        exclusionReason: l.exclusionReason,
        itemId: itemId,
        name: cfg.name,
        paramsLabel: cfg.paramsLabel || null,
        testCaseId: cfg.testCaseId === undefined ? null : cfg.testCaseId,
        testCaseHash: cfg.testCaseHash || (1400000000 + (itemId * 7919) % 500000000),
        codeRef: cfg.codeRef || 'features/clearing/margin_intraday.feature:' + (22 + (itemId % 140)),
        suitePath: cfg.suitePath || ('Feature: ' + l.name + ' / ' + (cfg.suiteSub || 'Margin Calculation')),
        status: cfg.status,
        defect: cfg.defect || null,
        startMs: cfg.startMs,
        startTime: isoAt(cfg.startMs),
        finalDurationMs: finalMs,
        cumulativeDurationMs: finalMs + retrySum,
        retryOverheadMs: retrySum,
        attemptCount: 1 + retries.length,
        hasRetries: retries.length > 0,
        retries: retries,
        // Own item attributes ONLY (never includes inherited launch attributes!)
        itemAttrs: cfg.itemAttrs.slice(),
        // Leaf predicate invariants (all true for primary search results)
        hasStats: true,
        hasChildren: false,
        statsTotal: 1,
        unavailable: cfg.unavailable || null,
        logs: cfg.logs !== undefined ? cfg.logs : (cfg.status === 'FAILED' ? pick(rng, errorSamples) : [])
      });
    }

    // ------------------------------------------------------------------
    // 1) EXACTLY 138 FAILED leaf executions matching flagship query:
    //    status=FAILED + lattr=cycle_id:20261205-001 + iattr=component:Margin Calculation
    //    Distributed across 18 completed DEFAULT launches (NOT #4316 inherited trap, NOT #4298 interrupted!)
    //    Deterministic timestamps monotonically spaced from NOW-1h down to NOW-12h so ordering is crystal clear!
    // ------------------------------------------------------------------
    var flagshipLaunchIds = [
      4301, 4302, 4303, 4304, 4305, 4306, 4295, 4307, 4308,
      4309, 4310, 4311, 4312, 4313, 4314, 4294, 4315, 4318
    ];

    for (var i = 0; i < 138; i++) {
      var rank = i + 1; // 1..138 in newest-first order
      var launchIdx = Math.min(flagshipLaunchIds.length - 1, Math.floor((i / 138) * flagshipLaunchIds.length));
      var lid = flagshipLaunchIds[launchIdx];
      var itemId = 91000 + rank;
      var tMs = NOW_MS - 62 * MIN_MS - i * 4 * MIN_MS - (i % 3) * 17000;
      var def = defects[i % defects.length];
      var layer = layers[i % layers.length];
      var prio = prios[i % prios.length];
      var owner = owners[i % owners.length];
      var tpl = marginTemplates[i % marginTemplates.length];
      var tcid = 'TC-MRG-' + String(100 + rank).padStart(4, '0');
      var params = null;
      var iAttrs = ['component:Margin Calculation', 'layer:' + layer, 'priority:' + prio, 'owner_team:' + owner];
      if (i % 7 === 0) iAttrs.push('spec:iso20022:pacs008');
      if (i % 11 === 0) iAttrs.push('quarantine-candidate'); // bare case tag!
      if (i % 9 === 0) iAttrs.push('regression-core');       // bare case tag!

      var retries = [];
      if (i % 8 === 0) {
        retries = [
          { id: itemId * 10 + 1, status: 'FAILED', durationMs: 3100 + (i % 5) * 420 }
        ];
      }
      var durMs = 1400 + ((i * 733) % 16200);
      var unavailable = null;
      var name = tpl;
      var codeRef = 'features/clearing/margin_cycle.feature:' + (24 + (i % 110));

      // Curated Page 1 anchors (rows 1..50)
      if (rank === 1) {
        lid = 4301;
        name = 'Calculate intraday variation margin call against member collateral pool';
        params = 'HKD · IRS';
        tcid = 'TC-MRG-0101';
        def = defects[0];
        iAttrs = ['component:Margin Calculation', 'layer:api', 'priority:p0', 'owner_team:risk-core', 'spec:iso20022:pacs008'];
        retries = [{ id: 910011, status: 'FAILED', durationMs: 2800 }, { id: 910012, status: 'FAILED', durationMs: 3400 }];
        durMs = 4200;
      } else if (rank === 2) {
        lid = 4301;
        name = 'Reconcile omnibus client sub-account initial margin segregation';
        params = 'slice=1';
        tcid = 'TC-MRG-0108'; // duplicate pair #1 inside #4301
        def = defects[1];
      } else if (rank === 3) {
        lid = 4301;
        name = 'Reconcile omnibus client sub-account initial margin segregation';
        params = 'slice=2';
        tcid = 'TC-MRG-0108'; // duplicate pair #2 inside #4301
        def = defects[0];
      } else if (rank === 5) {
        lid = 4302;
        name = 'VerifyCrossCurrencyInitialMarginHaircutScheduleCalculationForSegregatedOmnibusClearingMemberAccount_ISDA_SIMM_v2_6_5_ISO20022_pacs_008_001_10_WithoutTruncationOverflow';
        tcid = 'TC-MRG-LONG-0001';
        codeRef = 'features/clearing/cross_currency_simm_haircut_overflow_validation_suite_v2.feature:412';
      } else if (rank === 7) {
        lid = 4302;
        name = '计算跨币种初始保证金 / Calculate cross-currency ISDA SIMM initial margin sensitivity buckets and 抵押品折扣率 collateral haircuts for 沪深港通 Northbound segregated institutional accounts during afternoon volatility spike';
        tcid = 'TC-MRG-CJK-0002';
      } else if (rank === 9) {
        lid = 4303;
        name = 'Verify margin surplus release after intraday cash top-up settles';
        retries = [
          { id: 910091, status: 'FAILED', durationMs: 4100 },
          { id: 910092, status: 'FAILED', durationMs: 5200 }
        ];
        durMs = 4800;
        def = defects[1];
      } else if (rank === 11) {
        lid = 4303;
        name = 'Apply liquidity concentration charge for oversized IRS positions';
        tcid = 'TC-MRG-0115'; // healthy sibling right above deleted row #12
        params = 'book=HK-MAIN';
      } else if (rank === 12) {
        lid = 4303;
        name = 'Apply liquidity concentration charge for oversized IRS positions';
        tcid = 'TC-MRG-0115'; // unavailable 404 — MUST NOT substitute row #11!
        params = 'book=SG-AUX';
        unavailable = 'deleted_404';
      } else if (rank === 14) {
        lid = 4295; // ad-hoc excluded from dashboard cohort right on page 1
        name = 'Hotfix check: intraday variation margin recalculation after emergency curve patch';
        tcid = 'TC-MRG-ADHOC-01';
      }

      // Curated Page 3 anchors (rows 101..138 — primary acceptance test path!)
      if (rank === 101) {
        lid = 4313;
        name = 'Cap cross-currency basis spread shock under stressed market regime';
        params = 'USD/JPY';
        tcid = 'TC-MRG-0241';
        def = defects[0];
      } else if (rank === 102) {
        lid = 4314;
        name = 'Validate end-of-day initial margin recalculation after curve shift';
        params = 'HKD · +50bps';
        tcid = 'TC-MRG-0242';
        retries = [{ id: 911021, status: 'FAILED', durationMs: 2650 }];
        durMs = 3920;
        def = defects[1];
      } else if (rank === 103) {
        lid = 4314;
        name = 'Split variation margin liability across multi-currency settlement accounts';
        params = 'account=OMNIBUS-A';
        tcid = 'TC-MRG-0244'; // duplicate pair #1 on Page 3
        def = defects[0];
      } else if (rank === 104) {
        lid = 4314;
        name = 'Split variation margin liability across multi-currency settlement accounts';
        params = 'account=OMNIBUS-B';
        tcid = 'TC-MRG-0244'; // duplicate pair #2 on Page 3
        def = defects[2];
      } else if (rank === 105) {
        lid = 4294; // obs:unmatched excluded from dashboard cohort on Page 3!
        name = 'AssertIntradayVariationMarginMinimumTransferAmountRounding_HKEX_OTC_Clear_MemberPool_AccountID_00008492019485729104_ExceedsThresholdBufferWithoutPrecisionDrift';
        tcid = 'TC-MRG-LONG-0105';
      } else if (rank === 106) {
        lid = 4314;
        name = 'Split variation margin liability across multi-currency settlement accounts';
        params = 'account=OMNIBUS-C';
        tcid = 'TC-MRG-0244'; // deleted 404 sharing exact same testCaseId as 103 & 104!
        unavailable = 'deleted_404';
      } else if (rank === 108) {
        lid = 4315;
        name = 'Recompute vega margin charge following volatility surface refresh';
        params = 'tenor=5Y';
        tcid = 'TC-MRG-0248';
        retries = [
          { id: 911081, status: 'FAILED', durationMs: 1940 },
          { id: 911082, status: 'FAILED', durationMs: 2380 }
        ];
        durMs = 3120;
      } else if (rank === 109) {
        lid = 4315;
        name = 'Verify confidential clearing member stress-loss add-on allocation';
        tcid = 'TC-MRG-0249';
        unavailable = 'forbidden_403';
      } else if (rank === 112) {
        lid = 4315;
        name = 'Generate regulatory margin deficit export XML for T+0 audit';
        tcid = 'TC-MRG-0252';
        unavailable = 'evidence_unavailable';
      } else if (rank === 115) {
        lid = 4318;
        name = 'Verify zero-error-log failure placeholder when attachment omitted';
        tcid = 'TC-MRG-0255';
        // Valid execution but empty logs
      }

      addItem({
        launchId: lid,
        itemId: itemId,
        name: name,
        paramsLabel: params,
        testCaseId: tcid,
        codeRef: codeRef,
        suiteSub: 'Margin Calculation',
        status: 'FAILED',
        defect: def,
        startMs: tMs,
        durationMs: durMs,
        retries: retries,
        itemAttrs: iAttrs,
        unavailable: unavailable,
        logs: rank === 115 ? [] : ((rank === 1 || rank === 102) ? longClearingLogs : undefined)
      });
    }

    // ------------------------------------------------------------------
    // 2) INTERRUPTED launch #4298 items (4 FAILED + 2 INTERRUPTED — only appear when includeInterrupted=true!)
    // ------------------------------------------------------------------
    for (var k = 0; k < 6; k++) {
      var isInt = k >= 4;
      addItem({
        launchId: 4298,
        itemId: 92001 + k,
        name: (isInt ? '[Interrupted mid-step] ' : '') + marginTemplates[(k + 3) % marginTemplates.length],
        paramsLabel: 'worker-' + (k + 1),
        testCaseId: 'TC-MRG-INT-0' + (k + 1),
        suiteSub: 'Intraday Margin',
        status: isInt ? 'INTERRUPTED' : 'FAILED',
        defect: isInt ? null : defects[3],
        startMs: NOW_MS - 2 * HOUR_MS - 19 * MIN_MS - k * 90000,
        durationMs: 9200 + k * 1400,
        itemAttrs: ['component:Margin Calculation', 'layer:batch', 'priority:p0', 'owner_team:risk-core'],
        logs: [
          { level: 'WARN', offset: '00:08.110', msg: 'CI runner received SIGTERM during clearing worker pod drain' },
          { level: 'ERROR', offset: '00:09.204', msg: 'Execution stopped before launch completion (INTERRUPTED)' }
        ]
      });
    }

    // ------------------------------------------------------------------
    // 3) Inherited Launch Tag Trap items in #4316
    //    Launch #4316 HAS `component:Margin Calculation`, but these items' OWN itemAttrs have `component:Settlement`!
    //    Must NOT match `iattr: component:Margin Calculation`!
    // ------------------------------------------------------------------
    for (var tr = 0; tr < 10; tr++) {
      addItem({
        launchId: 4316,
        itemId: 92101 + tr,
        name: otherTemplates.Settlement[tr % otherTemplates.Settlement.length] + ' (launch-inherited tag test)',
        testCaseId: 'TC-TRAP-' + String(tr + 1).padStart(3, '0'),
        suiteSub: 'Settlement',
        status: 'FAILED',
        defect: defects[tr % defects.length],
        startMs: NOW_MS - 11 * HOUR_MS - tr * 2 * MIN_MS,
        durationMs: 2200 + tr * 310,
        itemAttrs: ['component:Settlement', 'layer:api', 'priority:p1', 'owner_team:settlement-ops']
      });
    }

    // ------------------------------------------------------------------
    // 4) Exact Case-Sensitive testCaseId collision pair: TC-SET-0412 (14 rows) vs tc-set-0412 (3 rows)
    //    Includes duplicate physical executions inside same launch #4301 & #4302!
    // ------------------------------------------------------------------
    var tcLaunches = [4301, 4301, 4302, 4303, 4304, 4305, 4306, 4307, 4308, 4317, 4280, 4281, 4282, 4283];
    tcLaunches.forEach(function (lid2, idx) {
      var st = (idx === 1 || idx === 3 || idx === 6 || idx === 10) ? 'FAILED' : (idx === 8 ? 'SKIPPED' : 'PASSED');
      var paramTag = idx === 0 ? 'slice=1 · BOND' : idx === 1 ? 'slice=2 · BOND' : ('inst-' + (idx + 1));
      addItem({
        launchId: lid2,
        itemId: 93001 + idx,
        name: 'Verify position adjustment on intraday netting cutoff',
        paramsLabel: paramTag,
        testCaseId: 'TC-SET-0412',
        testCaseHash: 1540291327,
        codeRef: 'features/clearing/netting_cutoff.feature:88',
        suiteSub: 'Settlement',
        status: st,
        defect: st === 'FAILED' ? defects[idx % 2] : null,
        startMs: launchById[lid2].startMs - (idx + 1) * 45000,
        durationMs: 2900 + idx * 640,
        retries: idx === 1 ? [{ id: 930021, status: 'FAILED', durationMs: 2100 }] : [],
        itemAttrs: ['component:Settlement', 'layer:contract', 'priority:p0', 'owner_team:post-trade', 'spec:iso20022:pacs008']
      });
    });

    // Lowercase sibling pair `tc-set-0412` (same 32-bit hash simulated to show exact case-sensitive verification!)
    [4301, 4305, 4280].forEach(function (lid3, idx) {
      addItem({
        launchId: lid3,
        itemId: 93101 + idx,
        name: 'Verify legacy lowercase netting cutoff compatibility check',
        paramsLabel: 'legacy-case-' + (idx + 1),
        testCaseId: 'tc-set-0412',
        testCaseHash: 1540291327, // deliberate hash collision with TC-SET-0412!
        codeRef: 'features/clearing/netting_legacy.feature:19',
        suiteSub: 'Settlement',
        status: idx === 0 ? 'FAILED' : 'PASSED',
        defect: idx === 0 ? defects[2] : null,
        startMs: launchById[lid3].startMs - 500000 - idx * 30000,
        durationMs: 1850 + idx * 290,
        itemAttrs: ['component:Settlement', 'layer:api', 'priority:p2', 'owner_team:post-trade']
      });
    });

    // ------------------------------------------------------------------
    // 5) Historical Launch #3812 (> 30d & > 400th run excluded from Dashboard cohort)
    // ------------------------------------------------------------------
    for (var h = 0; h < 8; h++) {
      var hSt = h < 5 ? 'FAILED' : 'PASSED';
      addItem({
        launchId: 3812,
        itemId: 80101 + h,
        name: (h === 0 ? 'Legacy October release: ' : '') + marginTemplates[(h * 2) % marginTemplates.length],
        testCaseId: 'TC-HIST-00' + (h + 1),
        suiteSub: 'Margin Calculation',
        status: hSt,
        defect: hSt === 'FAILED' ? defects[h % defects.length] : null,
        startMs: launchById[3812].startMs - h * 5 * MIN_MS,
        durationMs: 3600 + h * 810,
        itemAttrs: ['component:Margin Calculation', 'layer:' + layers[h % 4], 'priority:p0', 'owner_team:risk-core']
      });
    }

    // ------------------------------------------------------------------
    // 6) Broad diverse PASSED / SKIPPED / FAILED executions across all other components & prior cycles
    //    Reaches 324 total leaf items!
    // ------------------------------------------------------------------
    var compNames = ['Settlement', 'Trade Novation', 'Position Management', 'Collateral', 'Margin Calculation'];
    var poolLaunches = [4301, 4302, 4303, 4304, 4305, 4306, 4307, 4308, 4317, 4280, 4281, 4282, 4283, 4270, 4255];
    for (var m = 0; m < 145; m++) {
      var pLid = poolLaunches[m % poolLaunches.length];
      var comp = compNames[m % compNames.length];
      var isCycle05 = launchById[pLid].attrs.indexOf('cycle_id:20261205-001') !== -1;
      // Keep flagship count EXACTLY 138 by making cycle 20261205 Margin Calculation rows PASSED/SKIPPED here
      var pStatus;
      if (isCycle05 && comp === 'Margin Calculation') {
        pStatus = (m % 5 === 0) ? 'SKIPPED' : 'PASSED';
      } else {
        pStatus = (m % 4 === 0) ? 'FAILED' : (m % 9 === 0 ? 'SKIPPED' : 'PASSED');
      }
      var list = comp === 'Margin Calculation' ? marginTemplates : otherTemplates[comp];
      var pName = list[m % list.length];
      if (m === 22) {
        pName = 'VerifyDvPModel1MultiCurrencyRTGSCashFinalityWithoutDeadlock_https://settlement.internal.example/api/v2/instructions/ISO20022_sese_023_001_09/reconcile_batch_token_948102948102948102';
      }
      var pRetries = (pStatus === 'PASSED' && m % 13 === 0)
        ? [{ id: 940000 + m, status: 'FAILED', durationMs: 2450 }]
        : [];
      var pAttrs = [
        'component:' + comp,
        'layer:' + layers[m % 4],
        'priority:' + prios[m % 3],
        'owner_team:' + owners[m % 4]
      ];
      if (m % 12 === 0) pAttrs.push('regression-core');
      if (m === 17) pAttrs = []; // unattributed item edge case

      addItem({
        launchId: pLid,
        itemId: 94001 + m,
        name: pName,
        testCaseId: m === 19 ? null : ('TC-' + comp.slice(0, 3).toUpperCase() + '-' + String(500 + m)),
        suiteSub: comp,
        status: pStatus,
        defect: pStatus === 'FAILED' ? defects[m % defects.length] : null,
        startMs: launchById[pLid].startMs - (m % 40) * 65000 - 120000,
        durationMs: 900 + ((m * 997) % 14500),
        retries: pRetries,
        itemAttrs: pAttrs
      });
    }

    // Underlying live v0.5.7 Dashboard anchor rows (for local `/` instant filtering demo!)
    var dashboardRows = [
      { id: 423501, name: 'Apply cross-currency FX haircut schedule to pledged sovereign bonds', testCaseId: 'sim-clearing-eod-preprod-04', status: 'PASSED', component: 'Margin Calculation', layer: 'ui', prio: 'P0', duration: '20.7s', defect: null },
      { id: 423502, name: 'Calculate intraday variation margin call against member collateral pool', testCaseId: 'sim-clearing-eod-preprod-05', status: 'FAILED', component: 'Margin Calculation', layer: 'api', prio: 'P0', duration: '3.9s', defect: 'TI' },
      { id: 423503, name: 'Enforce minimum transfer amount rounding on variation margin calls', testCaseId: 'sim-clearing-eod-preprod-06', status: 'PASSED', component: 'Margin Calculation', layer: 'batch', prio: 'P0', duration: '4.8s', defect: null },
      { id: 423504, name: 'Recalculate clearing member default fund waterfall contribution', testCaseId: 'sim-clearing-eod-preprod-07', status: 'PASSED', component: 'Margin Calculation', layer: 'api', prio: 'P0', duration: '4.4s', defect: null },
      { id: 423505, name: 'Trigger real-time intraday margin breach alert above 15% jump', testCaseId: 'sim-clearing-eod-preprod-08', status: 'FAILED', component: 'Margin Calculation', layer: 'contract', prio: 'P0', duration: '4.8s', defect: 'PB' },
      { id: 423506, name: 'Generate buy-in notice after T+2 settlement fail grace window expires', testCaseId: 'sim-clearing-eod-preprod-09', status: 'PASSED', component: 'Settlement', layer: 'batch', prio: 'P1', duration: '8.3s', defect: null },
      { id: 423507, name: 'Ingest SWIFT MT548 settlement status updates with idempotent replay', testCaseId: 'sim-clearing-eod-preprod-10', status: 'PASSED', component: 'Settlement', layer: 'api', prio: 'P1', duration: '9.1s', defect: null },
      { id: 423508, name: 'Reconcile cash sweep settlement totals with central bank RTGS ledger', testCaseId: 'sim-clearing-eod-preprod-11', status: 'PASSED', component: 'Settlement', layer: 'contract', prio: 'P1', duration: '22.2s', defect: null },
      { id: 423509, name: 'Validate ISO 20022 sese.023 settlement instruction schema constraints', testCaseId: 'sim-clearing-eod-preprod-12', status: 'PASSED', component: 'Settlement', layer: 'ui', prio: 'P1', duration: '6.8s', defect: null },
      { id: 423510, name: 'Verify DvP Model 1 securities delivery against central bank cash finality', testCaseId: 'sim-clearing-eod-preprod-13', status: 'PASSED', component: 'Settlement', layer: 'contract', prio: 'P1', duration: '6.9s', defect: null },
      { id: 423511, name: 'Freeze continuous clearing cycle ledger at end-of-day cut-off sequence', testCaseId: 'sim-clearing-eod-preprod-14', status: 'PASSED', component: 'Position Management', layer: 'batch', prio: 'P2', duration: '5.0s', defect: null },
      { id: 423512, name: 'Archive immutable regulatory EMIR batch export snapshot to compliance', testCaseId: 'sim-clearing-eod-preprod-15', status: 'PASSED', component: 'Trade Novation', layer: 'contract', prio: 'P2', duration: '4.2s', defect: null }
    ];

    return {
      key: 'clearing',
      label: 'clearing',
      kind: 'governed',
      anchorFilterConfigured: true,
      anchorFilterName: 'qi-all-default-launches',
      simulatedServerMeta: {
        simulatedRowCount: items.length,
        simulatedLaunchCount: launches.length,
        partialCapCandidateLaunches: 540,
        partialCapCoveredLaunches: 200,
        anchorHorizon: 2000
      },
      defaultDashboardContext: {
        workspace: 'failures',
        scope: 'EOD clearing batch · Pre-Prod (16)',
        window: '14d',
        groupBy: 'Component (100%)',
        anchorLaunchId: 4235,
        baselineLaunchId: 4234,
        failCount: 2,
        diagCount: 2
      },
      scopes: [
        'EOD clearing batch · Pre-Prod (16)',
        'CCD regression · SIT (20)',
        'All observed launches (28)'
      ],
      launchTagSuggestions: [
        'cycle_id:20261205-001',
        'cycle_id:20261204-001',
        'cycle_id:20261129-001',
        'cycle_id:20261018-001',
        'env:sit',
        'env:uat',
        'env:preprod',
        'run_type:system',
        'run_type:regression',
        'run_type:adhoc',
        'instrument_type:IRS',
        'instrument_type:BOND',
        'instrument_type:EQUITY',
        'instrument_type:FX_SPOT',
        'instrument_type:FX_FWD',
        'instrument_type:CDS',
        'instrument_type:REPO',
        'region:hk',
        'region:sg',
        'build:rel:2026.12.05-rc1',
        'eod-critical',
        'canary-checked',
        'obs:unmatched'
      ],
      caseTagSuggestions: [
        'component:Margin Calculation',
        'component:Settlement',
        'component:Trade Novation',
        'component:Position Management',
        'component:Collateral',
        'layer:api',
        'layer:batch',
        'layer:contract',
        'layer:ui',
        'priority:p0',
        'priority:p1',
        'priority:p2',
        'owner_team:risk-core',
        'owner_team:margin-eng',
        'owner_team:post-trade',
        'owner_team:settlement-ops',
        'spec:iso20022:pacs008',
        'quarantine-candidate',
        'regression-core'
      ],
      flagshipQuery: {
        mode: 'scenarioName',
        text: '',
        statuses: ['FAILED'],
        defects: [],
        window: '14d_auto',
        dateFrom: '',
        dateTo: '',
        launchName: '',
        includeInterrupted: false,
        hasRetries: false,
        lattr: ['cycle_id:20261205-001'],
        iattr: ['component:Margin Calculation']
      },
      sampleTcid: 'TC-SET-0412',
      launches: launches,
      items: items,
      dashboardRows: dashboardRows
    };
  }

  // Project 2: Generic Observed Web/API project (ZERO clearing terms, unconfigured anchor -> Path D <= 18)
  function buildPaymentsApi() {
    var services = ['checkout', 'webhooks', 'oauth', 'refunds'];
    var branches = ['main', 'release/4.8', 'hotfix/hmac-replay'];
    var regions = ['eu-west', 'ap-east', 'us-east'];
    var launches = [];

    for (var i = 0; i < 21; i++) {
      var lid = 2122 - i;
      var svc = services[i % services.length];
      var br = branches[i % 2 === 0 ? 0 : (i % 3)];
      var reg = regions[i % regions.length];
      var isAdhoc = i === 13;
      var attrs = [
        'branch:' + br,
        'service:' + svc,
        'tier:' + (i % 2 === 0 ? 'edge' : 'core'),
        'region:' + reg,
        'image:sha256:9f86d0'
      ];
      if (i % 3 === 0) attrs.push('nightly');     // bare launch tag
      if (i % 4 === 0) attrs.push('pci-scope');   // bare launch tag
      if (isAdhoc) attrs.push('manual-replay');   // bare launch tag

      launches.push({
        launchId: lid,
        number: lid,
        name: (isAdhoc ? 'adhoc-webhook-replay' : (svc + '-api-ci')),
        status: i % 5 === 4 ? 'PASSED' : 'FAILED',
        mode: 'DEFAULT',
        startTime: isoAt(NOW_MS - (i + 1) * 9 * HOUR_MS),
        startMs: NOW_MS - (i + 1) * 9 * HOUR_MS,
        cohortRank: i + 1,
        excludedFromDashboard: isAdhoc,
        exclusionReason: isAdhoc ? 'adhoc' : null,
        attrs: attrs
      });
    }
    // Interrupted launch
    launches.push({
      launchId: 21190,
      number: 21190,
      name: 'webhooks-canary-interrupted',
      status: 'INTERRUPTED',
      mode: 'DEFAULT',
      startTime: isoAt(NOW_MS - 3 * HOUR_MS),
      startMs: NOW_MS - 3 * HOUR_MS,
      cohortRank: 22,
      excludedFromDashboard: true,
      exclusionReason: 'interrupted',
      attrs: ['branch:main', 'service:webhooks', 'tier:edge', 'region:eu-west', 'pci-scope']
    });
    // Historical launch (> 30d)
    launches.push({
      launchId: 1802,
      number: 1802,
      name: 'checkout-api-legacy-v4-4',
      status: 'FAILED',
      mode: 'DEFAULT',
      startTime: isoAt(NOW_MS - 52 * DAY_MS),
      startMs: NOW_MS - 52 * DAY_MS,
      cohortRank: 462,
      excludedFromDashboard: true,
      exclusionReason: 'historical',
      attrs: ['branch:release/4.4', 'service:checkout', 'tier:core', 'region:eu-west', 'nightly']
    });

    var templates = [
      'Validate webhook HMAC-SHA256 replay protection window rejects expired timestamp',
      'Verify OAuth2 refresh token rotation revokes reused grant immediately',
      'Enforce idempotency key deduplication on concurrent POST /v2/charges calls',
      'Reject partial refund exceeding captured transaction balance',
      'Handle 3DS2 challenge timeout gracefully without double capture',
      'Verify dead-letter queue backoff after 5 consecutive webhook 502 responses',
      'Strip PAN and CVV headers from structured error telemetry payload',
      'Validate cursor pagination stability when ledger appends new payouts'
    ];
    var defects = [
      { code: 'TO_INVESTIGATE', short: 'TI', label: 'To Investigate' },
      { code: 'PRODUCT_BUG', short: 'PB', label: 'Product Bug' },
      { code: 'AUTOMATION_BUG', short: 'AB', label: 'Automation Bug' },
      { code: 'SYSTEM_ISSUE', short: 'SI', label: 'System Issue' }
    ];
    var endpoints = ['v2/charges', 'v2/refunds', 'v2/webhooks', 'oauth/token'];
    var bareCase = ['smoke', 'webhook', 'flaky-watch', 'idempotency'];

    var items = [];
    var idSeq = 50001;
    launches.forEach(function (l, lIdx) {
      var perLaunch = l.launchId === 21190 ? 3 : (l.launchId === 1802 ? 4 : 7);
      for (var j = 0; j < perLaunch; j++) {
        var isFailed = l.status === 'INTERRUPTED' ? (j < 2) : (j < 4);
        var st = l.status === 'INTERRUPTED' && j === 2 ? 'INTERRUPTED' : (isFailed ? 'FAILED' : (j === 6 ? 'SKIPPED' : 'PASSED'));
        var name = templates[(lIdx + j) % templates.length];
        var tcid = 'PAY-' + (j % 2 === 0 ? 'WH' : 'CHK') + '-' + String(100 + lIdx * 10 + j);
        var params = null;
        var unavail = null;
        var iAttrs = [
          'endpoint:' + endpoints[(lIdx + j) % endpoints.length],
          'protocol:' + (j % 3 === 0 ? 'grpc' : 'rest'),
          'severity:' + (j < 2 ? 'high' : 'medium'),
          bareCase[(lIdx + j) % bareCase.length]
        ];
        if (j === 0 && lIdx < 18) {
          if (iAttrs.indexOf('webhook') === -1) iAttrs.push('webhook');
        }
        if (lIdx === 0 && j === 0) {
          tcid = 'PAY-AUTH-004';
          name = 'Verify OAuth2 refresh token rotation revokes reused grant immediately';
          params = 'client=web';
        } else if (lIdx === 0 && j === 1) {
          tcid = 'pay-auth-004'; // case-sensitive collision pair
          name = 'Verify lowercase client token compatibility check';
          params = 'client=legacy';
        } else if (lIdx === 1 && (j === 0 || j === 1)) {
          tcid = 'PAY-WH-019'; // duplicate physical item
          params = j === 0 ? 'attempt-group=A' : 'attempt-group=B';
        } else if (lIdx === 2 && j === 1) {
          name = 'VerifyWebhookDeliverySignatureHeader_X_Signature_SHA256_ed25519_FallbackVerificationForLongTenantCallbackEndpoint_https://merchant-callback.example.org/hooks/v2/payments_events_stream_receiver';
          tcid = 'PAY-LONG-001';
        } else if (lIdx === 4 && j === 2) {
          unavail = 'deleted_404';
        }

        var retries = (j === 2 && isFailed) ? [{ id: idSeq * 10 + 1, status: 'FAILED', durationMs: 620 }] : [];
        var dur = 320 + ((idSeq * 211) % 3400);
        items.push({
          project: 'payments-api',
          launchId: l.launchId,
          launchNumber: l.number,
          launchName: l.name,
          launchStatus: l.status,
          launchMode: l.mode,
          launchShape: 'standard',
          launchStartMs: l.startMs,
          launchStartTime: l.startTime,
          launchAttrs: l.attrs.slice(),
          cohortRank: l.cohortRank,
          excludedFromDashboard: l.excludedFromDashboard,
          exclusionReason: l.exclusionReason,
          itemId: idSeq,
          name: name,
          paramsLabel: params,
          testCaseId: tcid,
          testCaseHash: 880000000 + (idSeq * 3571) % 200000000,
          codeRef: 'tests/api/' + endpoints[j % 4].replace('/', '_') + '.spec.ts:' + (30 + j * 14),
          suitePath: 'Suite: ' + l.name + ' / ' + endpoints[j % 4],
          status: st,
          defect: st === 'FAILED' ? defects[(lIdx + j) % defects.length] : null,
          startMs: l.startMs - j * 90000,
          startTime: isoAt(l.startMs - j * 90000),
          finalDurationMs: dur,
          cumulativeDurationMs: dur + (retries[0] ? retries[0].durationMs : 0),
          retryOverheadMs: retries[0] ? retries[0].durationMs : 0,
          attemptCount: 1 + retries.length,
          hasRetries: retries.length > 0,
          retries: retries,
          itemAttrs: iAttrs,
          hasStats: true,
          hasChildren: false,
          statsTotal: 1,
          unavailable: unavail,
          logs: st === 'FAILED' ? (lIdx === 0 && j === 0 ? [
            { level: 'INFO', offset: '00:00.012', msg: 'POST https://auth-gw.internal.example/oauth/token (grant_type=refresh_token, client=web, traceId=tr-50001)' },
            { level: 'INFO', offset: '00:00.068', msg: 'Issued rotated refresh token family=fam_881a049c gen=2 ttl=86400s (revoked gen=1 id=rt_3301f9)' },
            { level: 'INFO', offset: '00:00.125', msg: 'Replaying revoked gen=1 refresh token id=rt_3301f9 to verify immediate family revocation across edge nodes' },
            { level: 'WARN', offset: '00:00.289', msg: 'Edge replica eu-west-1c revocation bloom filter lag=1,420ms (> threshold 250ms)' },
            { level: 'ERROR', offset: '00:00.418', msg: 'AssertionError [ERR_ASSERTION]: Expected HTTP 401 {"error":"invalid_grant","reason":"token_reused"} but received HTTP 200 OK' },
            { level: 'ERROR', offset: '00:00.419', msg: '  Response headers: x-edge-node=gw-eu-west-1c-09, x-token-family=fam_881a049c, cache-control=no-store, x-request-id=req_01jfa92m0x8831k' },
            { level: 'ERROR', offset: '00:00.420', msg: '  at verifyRefreshTokenReuseRevoked (tests/api/oauth_token.spec.ts:74:11)' },
            { level: 'ERROR', offset: '00:00.421', msg: '  at process.processTicksAndRejections (node:internal/process/task_queues:105:5)' },
            { level: 'ERROR', offset: '00:00.422', msg: '  at async TestRunner.runCase (node_modules/vitest/dist/chunks/runner.js:412:17)' },
            { level: 'INFO', offset: '00:00.495', msg: 'Cleanup: revoked synthetic client session fam_881a049c via admin backchannel (HTTP 204)' }
          ] : [
            { level: 'INFO', offset: '00:00.041', msg: 'POST /' + endpoints[j % 4] + ' (traceId=tr-' + idSeq + ')' },
            { level: 'ERROR', offset: '00:00.418', msg: 'AssertionError: expected HTTP status 200 but received 409 Conflict (replay_window_skew)' }
          ]) : []
        });
        idSeq++;
      }
    });

    var dashboardRows = [
      { id: 212201, name: 'Verify OAuth2 refresh token rotation revokes reused grant immediately', testCaseId: 'PAY-AUTH-004', status: 'FAILED', component: 'oauth/token', layer: 'rest', prio: 'high', duration: '0.4s', defect: 'TI' },
      { id: 212202, name: 'Validate webhook HMAC-SHA256 replay protection window rejects expired timestamp', testCaseId: 'PAY-WH-019', status: 'FAILED', component: 'v2/webhooks', layer: 'rest', prio: 'high', duration: '0.7s', defect: 'PB' },
      { id: 212203, name: 'Enforce idempotency key deduplication on concurrent POST /v2/charges calls', testCaseId: 'PAY-CHK-102', status: 'PASSED', component: 'v2/charges', layer: 'grpc', prio: 'high', duration: '0.6s', defect: null },
      { id: 212204, name: 'Reject partial refund exceeding captured transaction balance', testCaseId: 'PAY-CHK-103', status: 'PASSED', component: 'v2/refunds', layer: 'rest', prio: 'medium', duration: '0.9s', defect: null },
      { id: 212205, name: 'Strip PAN and CVV headers from structured error telemetry payload', testCaseId: 'PAY-WH-104', status: 'PASSED', component: 'v2/webhooks', layer: 'rest', prio: 'medium', duration: '0.5s', defect: null },
      { id: 212206, name: 'Validate cursor pagination stability when ledger appends new payouts', testCaseId: 'PAY-CHK-105', status: 'SKIPPED', component: 'v2/charges', layer: 'rest', prio: 'medium', duration: '0.2s', defect: null }
    ];

    return {
      key: 'payments-api',
      label: 'payments-api',
      kind: 'observed',
      anchorFilterConfigured: false,
      anchorFilterName: null,
      simulatedServerMeta: {
        simulatedRowCount: items.length,
        simulatedLaunchCount: launches.length,
        partialCapCandidateLaunches: 21,
        partialCapCoveredLaunches: 18,
        anchorHorizon: 2000
      },
      defaultDashboardContext: {
        workspace: 'failures',
        scope: 'All observed launches (21)',
        window: '14d',
        groupBy: 'Endpoint (100%)',
        anchorLaunchId: 2122,
        baselineLaunchId: 2121,
        failCount: 2,
        diagCount: 1
      },
      scopes: [
        'All observed launches (21)'
      ],
      launchTagSuggestions: [
        'branch:main',
        'branch:release/4.8',
        'branch:hotfix/hmac-replay',
        'service:checkout',
        'service:webhooks',
        'service:oauth',
        'service:refunds',
        'tier:edge',
        'tier:core',
        'region:eu-west',
        'region:ap-east',
        'region:us-east',
        'image:sha256:9f86d0',
        'nightly',
        'pci-scope',
        'manual-replay'
      ],
      caseTagSuggestions: [
        'endpoint:v2/charges',
        'endpoint:v2/refunds',
        'endpoint:v2/webhooks',
        'endpoint:oauth/token',
        'protocol:rest',
        'protocol:grpc',
        'severity:high',
        'severity:medium',
        'smoke',
        'webhook',
        'flaky-watch',
        'idempotency'
      ],
      flagshipQuery: {
        mode: 'scenarioName',
        text: '',
        statuses: ['FAILED'],
        defects: [],
        window: '14d',
        dateFrom: '',
        dateTo: '',
        launchName: '',
        includeInterrupted: false,
        hasRetries: false,
        lattr: [],
        iattr: []
      },
      sampleTcid: 'PAY-AUTH-004',
      launches: launches,
      items: items,
      dashboardRows: dashboardRows
    };
  }

  var clearing = buildClearing();
  var paymentsApi = buildPaymentsApi();

  global.FTE_V3_DATA = {
    NOW_MS: NOW_MS,
    DAY_MS: DAY_MS,
    projects: {
      'clearing': clearing,
      'payments-api': paymentsApi
    },
    projectOrder: ['clearing', 'payments-api']
  };
})(window);
