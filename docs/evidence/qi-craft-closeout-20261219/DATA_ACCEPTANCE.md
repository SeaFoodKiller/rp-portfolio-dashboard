# Independent DATA-READY Gate Acceptance Report

**Quality Intelligence Suite — QI Craft Scenario Closeout (`2026-12-19`)**

- **Gate Verdict:** **`DATA-READY: PASS`** (**36 / 36** independent raw-RP-API checks passed, **0** blocking discrepancies; 1 minor non-blocking `.feature` prose editorial note `OBS-DATA-01`)
- **Independent Role:** Functional / Decision Integrity Test Agent (`test`)
- **Independent Session ID:** `6a0a3c11-c640-4187-81e0-6524c3513866`
- **Verified Target Endpoint:** `http://rp-2607.localhost:18080/api/v1` (raw ReportPortal API only; Dashboard BFF aggregation was NOT called)
- **Verified Generation & Marker:** `qi-craft-uat-20261219-g2` (`pf.gen:qi-craft-uat-20261219-g2`)
- **Fixed Time Anchor & Timezone:** `as_of = 2026-12-19T02:35:00Z` · `Asia/Shanghai` (`UTC+08:00`)
- **Config File & SHA-256 Fingerprint:** `config/qi-craft-scenario.json` (`d6fab1faf40928078412ebecc364135a46c86796cb193487ac56e4d117fa36ee` — matches manifest `configSha256`)
- **Manifest File:** `output/qi-craft-implementation/scenario_dataset_manifest.json` (`renderedStreamsYamlSha256`: `6b6cd0d3fdb90f9ac94e5de6f615f7ad778e67e3299e55ae36ba98d4f77ba858`)
- **Raw Machine Verification Artifact:** `output/qi-craft-implementation/evidence/closeout_phase1/data_acceptance.json`

---

## 1. Project Provisioning & Isolation Audit

Verified directly via `GET /api/v1/project/{project}`, `GET /api/v1/{project}/launch`, and `GET /api/v1/{project}/launch/mode`:

| Project | Role | Auto-Analyzer (`analyzer.isAutoAnalyzerEnabled`) | Standard Subtype Locators (`ti001/pb001/ab001/si001`) | `pf.gen:qi-craft-uat-20261219-g2` Launches (DEFAULT / DEBUG) | Result |
|---|---|---|:---:|---:|:---:|
| `qi-craft-clearing` | Synthetic target | `false` | Present | 8 DEFAULT + 1 DEBUG = 9 (`#23805..#23813`) | **PASS** |
| `qi-craft-risk` | Synthetic target | `false` | Present | 6 DEFAULT + 0 DEBUG = 6 (`#23814..#23819`) | **PASS** |
| `qi-craft-connectivity` | Synthetic target | `false` | Present | 6 DEFAULT + 0 DEBUG = 6 (`#23820..#23825`) | **PASS** |
| `superadmin_personal` | Read-only large-history (`S08`) | Existing (untouched) | N/A | **0** (`4,071` existing launches preserved read-only) | **PASS** |
| `clearing` | Pre-existing non-synthetic | Existing (untouched) | N/A | **0 / 0** | **PASS** |
| `risk` | Pre-existing non-synthetic | Existing (untouched) | N/A | **0 / 0** | **PASS** |
| `trading` | Pre-existing non-synthetic | Existing (untouched) | N/A | **0 / 0** | **PASS** |
| `default_personal` | Pre-existing non-synthetic | Existing (untouched) | N/A | **0 / 0** | **PASS** |

- Total launches discovered in generation `qi-craft-uat-20261219-g2`: **21** (`#23805` through `#23825`), **0** unmatched launches.

---

## 2. Independent Raw-API Reconciliation & Expected-vs-Observed Oracle (8 Streams, 21 Launches)

Every launch was paginated completely via `GET /api/v1/{project}/item?filter.eq.launchId={id}&isLatest=false&launchesLimit=0&page.size=300` (e.g., 7 pages per 2,000-case CCD run). Statistical leaves were computed independently strictly using the contract rule `hasStats === true && hasChildren === false && statistics.executions.total === 1 && retryOf == null`.

### 2.1 Stream-Level Expected vs. Observed Business Oracle (`as_of = 2026-12-19T02:35:00Z`)

| Stream (`project`) | Actual Launch IDs (`base -> curr`) | Expected Leaves & Status | Observed Raw RP Leaves & Defects | Independent Pass Rate & Delta | Freshness at Anchor (Threshold: 1,560m = 26h) | Bucket / Counted | Status |
|---|---|---|---|---|---|---|---|
| `ccd-regression-sit` (`qi-craft-clearing`) | `r1:#23805`, `r2:#23806`, `r3:#23807` (base) -> `r4:#23808` (curr); excl `adhoc:#23809`, `debug:#23810` | `r1`: 1960/2000; `r2`: 1955/2000; `r3`: 1950/2000 (97.5%); `r4`: 1750/2000 (87.5%, 250F: 205 TI, 20 PB, 15 AB, 10 SI); 4 retried leaves (2 rec / 2 exh); non-stat step excluded; `adhoc` 25P + `DEBUG` 25P excluded | Exact match across all 6 launches (`r4`: `2,000` leaves, `1750 P / 250 F`, `ti001=205`, `pb001=20`, `ab001=15`, `si001=10`, `4` retried leaves [`2` PASSED / `2` FAILED], `1` non-stat row excluded; `adhoc #23809` 25P, `debug #23810` 25P `mode=DEBUG`) | **87.500%** (`−10.0 pp` vs `r3` 97.500%) | Fresh (`25.0m` old; natural stale at `2026-12-20T04:10:00Z`) | **Counted** (`Critical`) | **PASS** |
| `ncd-settlement-sit` (`qi-craft-clearing`) | `r1:#23811` (base) -> `r2:#23812` (`INTERRUPTED`) | Base 20 (18P/2F) vs curr 12 executed (`INTERRUPTED`, RP native `failed=4`): `8 P->P + 2 P->F` (10 matrix) + `2 P->INT` + `8` unobserved = `20`; formal delta withheld | Exact match: `#23811` 20 leaves (18P/2F); `#23812` `status=INTERRUPTED`, `12` leaves, RP native `failed=4`, exact `testCaseId` join gives `8 P->P`, `2 P->F`, `2 P->INTERRUPTED`, `8` unobserved (`10 + 2 + 8 = 20`) | **Withheld** (`changePp: null`, `officialDeltaAllowed: false`) | Fresh (`35.0m` old), incomplete | **Not counted** (`incomplete`) | **PASS** |
| `margin-validation-uat` (`qi-craft-clearing`) | `r1:#23813` (no prior baseline) | 1 run, 28/30 (93.333%), 2F (`1 PB`, `1 TI`), no baseline | Exact match: `#23813` `30` leaves (`28 P / 2 F`), 1 run only | **93.333%** (`changePp: null`, no baseline) | Fresh (`45.0m` old; natural stale at **`2026-12-20T03:50:00Z`** — earliest) | **Counted** (`Attention`) | **PASS** |
| `var-validation-sit` (`qi-craft-risk`) | `r1:#23814`, `r2:#23815` (base) -> `r3:#23816` (curr) | 3 runs, each 23/25 (92.0%, 2F: `1 PB`, `1 TI`), flat `0.0 pp` | Exact match across `#23814`, `#23815`, `#23816`: `25` leaves each (`23 P / 2 F`) | **92.000%** (`0.0 pp` flat) | Fresh (`30.0m` old; natural stale at `2026-12-20T04:05:00Z`) | **Counted** (`Attention`) | **PASS** |
| `frtb-stress-uat` (`qi-craft-risk`) | `r1:#23817`, `r2:#23818` (base) -> `r3:#23819` (curr) | `r1`: 19/25; `r2`: 20/25 (80.0%); `r3`: 23/25 (92.0%, `+12.0 pp`, 3 recovered + 2 persistent) | Exact match: `#23817` 19P, `#23818` 20P, `#23819` 23P; exact `testCaseId` join `r2 -> r3`: `3` recovered (`F->P`) + `2` persistent (`F->F`) | **92.000%** (`+12.0 pp` recovery) | Fresh (`32.0m` old; natural stale at `2026-12-20T04:03:00Z`) | **Counted** (`Attention`) | **PASS** |
| `fix-gateway-uat` (`qi-craft-connectivity`) | `r1:#23820`, `r2:#23821` (base) -> `r3:#23822` (curr) | 3 runs, each 20/20 (100.0%, `0.0 pp`, Healthy) | Exact match across `#23820`, `#23821`, `#23822`: `20` leaves each (`20 P`, `PASSED`) | **100.000%** (`0.0 pp` Healthy) | Fresh (`28.0m` old; natural stale at `2026-12-20T04:07:00Z`) | **Counted** (`Healthy`) | **PASS** |
| `dropcopy-recon-sit` (`qi-craft-connectivity`) | `r1:#23823`, `r2:#23824` (overdue) | 2 runs, latest 20/20 (100%), `endTime` 38h before anchor (`> 26h` -> `Stale`/Overdue) | Exact match: `#23824` `20` leaves (`20 P`), `age = 2,280.0m` (**38.00h** > 26h) | **Excluded** (`Stale` / Overdue) | Overdue (`38.00h` old) | **Not counted** (`overdue`) | **PASS** |
| `order-entry-smoke-preprod` (`qi-craft-connectivity`) | `r1:#23825` (`pf.run_type=adhoc` only) | 1 `adhoc` run (10/10) only (`allowedRunTypes: ["smoke","regression"]`) -> `No qualified run` (`Unknown`) | Exact match: `#23825` `10` leaves (`10 P`), `pf.run_type=adhoc` -> 0 qualified runs | **Excluded** (`Unknown` / No qualified run) | Missing qualified result | **Not counted** (`no-result`) | **PASS** |

### 2.2 Independent Portfolio Weighted Rollup Arithmetic

- **Counted Streams (`5 / 8`):** `ccd-regression-sit` (`1750/2000`) + `margin-validation-uat` (`28/30`) + `var-validation-sit` (`23/25`) + `frtb-stress-uat` (`23/25`) + `fix-gateway-uat` (`20/20`)
- **Not-Counted Streams (`3 / 8`):** `ncd-settlement-sit` (incomplete/interrupted), `dropcopy-recon-sit` (overdue at 38.00h > 26h), `order-entry-smoke-preprod` (no qualified run; adhoc only)
- **Weighted Counted Pass Rate:** `(1750 + 28 + 23 + 23 + 20) / (2000 + 30 + 25 + 25 + 20) = 1,844 / 2,100 = 87.8095%` (**`87.810%`** / **`87.81%`**)
- **Earliest Natural Freshness Expiry:** `margin-validation-uat` (`#23813` `endTime + 1,560m`) = **`2026-12-20T03:50:00Z`** (`2026-12-20 11:50:00 Asia/Shanghai`)

---

## 3. Identity Stability, S04 Pagination Depth, and Persisted Long-Content Audit

1. **Logical Identity Stability (`ccd-regression-sit` `r1..r4`):**
   - Exact `testCaseId` sets across `#23805`, `#23806`, `#23807`, and `#23808` are **100% identical** (`2,000` unique non-null IDs per run, 0 duplicates).
   - Static regex scan across all 2,000 `testCaseId`s confirmed **0** embedded timestamps, calendar dates, cycle IDs, or generation markers (`volatileHits = 0`).
2. **S04 Pagination Depth (`#23808` `r4`):**
   - Confirmed **`205`** `ti001` failed leaves (`>= 201`), guaranteeing genuine later pages at both `25 rows/page` (9 pages; e.g., `#613157` `ccd::case-0195`) and `100 rows/page` (3 pages; e.g., `#613210` `ccd::case-0248`).
3. **Designated Samples & Persisted Raw Log Content (`GET /api/v1/qi-craft-clearing/log`):**

| Sample Role | Item ID | `testCaseId` | Persisted `codeRef` | Name Len (Req / Persisted) | Max Log Len (Req / Persisted) | Independent Content Verification | Result |
|---|---:|---|---|---:|---:|---|:---:|
| **S06 Case A** | `613172` | `ccd::reconcile::obligation-current-day-omnibus-hkd` | `fixtures/synthetic/clearing/ccd_netting_reconcile.feature:142` (exists, 143 lines) | 198 / **198** | 602 / **602** (2 logs) | Shares exact top-level headline `AssertionError: Net settlement obligation reconciliation delta exceeded tolerance (0.01 HKD)`. Coherent arithmetic in persisted logs: `25,000,000 - 10,250,000 = 14,750,000`; expected haircut `500,000 (3.3898%)` -> `14,250,000`; applied haircut `531,500 (3.6034%)` -> `14,218,500`; delta `-31,500.00 HKD`. Input `batch_current_day_input.csv`. | **PASS** |
| **S06 Case B** | `613173` | `ccd::reconcile::obligation-prior-day-segregated-hkd` | `fixtures/synthetic/clearing/ccd_cutoff_loader.feature:142` (exists, 143 lines) | 199 / **199** | 605 / **605** (2 logs) | Shares exact identical top-level headline with Case A, while having distinct `testCaseId`, `itemId`, `codeRef`, input (`batch_prior_day_stale_cutoff.csv`, `PRIOR_DAY_T_MINUS_1`), and coherent arithmetic: `14,250,000` vs `13,890,000`, delta `-360,000.00 HKD`. | **PASS** |
| **S06 Case C** | `613207` | `ccd::diagnostics::missing-payload-trace-c` | `null` | 222 / **222** | 198 / **198** (1 log) | Explicitly `codeRef: null`; single minimal log states downstream payload snapshot & calculation trace were not captured and available evidence is insufficient to confirm root cause. | **PASS** |
| **S05 Long Evidence** | `613192` | `ccd::rounding::fx-half-up-long-trace` | `fixtures/synthetic/clearing/ccd_rounding_precision.feature:10` (exists, 11 lines) | 378 / **378** | 6,147 / **6,147** (1 log) | **0 truncation** on both long name (`378` chars) and multi-line log (`6,147` chars); explicitly marked synthetic precision rule. | **PASS** |
| **S05 Unreachable Ref** | `613193` | `ccd::rounding::external-adapter-unreachable-ref` | `synthetic-unreachable://clearing/external_settlement_adapter.rb:412` | 261 / **261** | 378 / **378** (1 log) | Clearly tagged synthetic unreachable ref for testing graceful degradation without forging links. | **PASS** |
| **S04 Page Samples** | `613157`, `613210` | `ccd::case-0195`, `ccd::case-0248` | `ccd_netting_reconcile.feature:40`, `:93` | 226 / **226** | 123, 148 | Both present as `ti001` FAILED leaves with long shared prefix and distinct trailing parameters. | **PASS** |

- **Non-Blocking Editorial Observation (`OBS-DATA-01`, P3):** While Case A's persisted RP logs (`#613172`) are 100% mathematically coherent (`expected_haircut = 500,000 = 3.3898%` vs `applied_haircut = 531,500 = 3.6034%`), line 142 of the companion static repo file `fixtures/synthetic/clearing/ccd_netting_reconcile.feature` currently reads `When collateral haircut rate 3.3898% (synthetic tier-B schedule) is applied instead of expected 3.1746%`. This does not affect RP persisted data or any scenario arithmetic, and is logged for optional prose alignment during Phase 3 cleanup.

---

## 4. Small-Subset Resume Idempotency & Refresh Generation Isolation

Tested strictly on `--streams fix-gateway-uat,dropcopy-recon-sit` (without duplicating the 2,000-case `ccd-regression-sit` stream) and reconciled directly via raw RP API (`GET /api/v1/qi-craft-connectivity/launch`):

1. **Preview Dry-Run (`preview`):** Verified `python3 seeder/qi_craft_scenario.py preview --generation qi-craft-uat-20261219-g2 --as-of 2026-12-19T02:35:00Z` exited 0 (`plannedLaunchCount: 21`, `plannedTotalLeaves: 8372`) with zero writes.
2. **Same-Generation Resume Idempotency (`qi-craft-uat-20261219-g2`):**
   - Command: `python3 seeder/qi_craft_scenario.py seed --generation qi-craft-uat-20261219-g2 --as-of 2026-12-19T02:35:00Z --streams fix-gateway-uat,dropcopy-recon-sit --manifest-out /tmp/qi-craft-resume-check.json`
   - Raw RP API result: **0 new launches created**; `pf.gen:qi-craft-uat-20261219-g2` still resolves strictly to exact original IDs **`[23820, 23821, 23822, 23823, 23824]`**; manifest `reusedCount == 5 / 5`. **PASS.**
3. **New-Generation Refresh Isolation (`qi-craft-uat-20261219-smoke-iso`, `as_of = 2026-12-19T02:38:00Z`):**
   - Command: `python3 seeder/qi_craft_scenario.py seed --generation qi-craft-uat-20261219-smoke-iso --as-of 2026-12-19T02:38:00Z --streams fix-gateway-uat,dropcopy-recon-sit --manifest-out /tmp/qi-craft-refresh-iso-check.json`
   - Raw RP API result:
     - Original generation `pf.gen:qi-craft-uat-20261219-g2` STILL has exact 5 original launches `[23820, 23821, 23822, 23823, 23824]` (**0 cross-generation leakage**).
     - New generation `pf.gen:qi-craft-uat-20261219-smoke-iso` created **5 brand-new disjoint launches `[23826, 23827, 23828, 23829, 23830]`**, with `fix-gateway-uat` fresh (`28.0m` before `02:38:00Z`) and `dropcopy-recon-sit` still deliberately overdue (**`38.00h`** > 26h before `02:38:00Z`). **PASS.**

---

## 5. Scenario Readiness Mapping (`S01`–`S08`)

| Scenario | Readiness Basis in Verified Generation `qi-craft-uat-20261219-g2` | Data Status |
|---|---|:---:|
| **S01** (Manager mixed brief) | 3 synthetic projects, 8 governed streams, 5/8 counted (`1,844/2,100 = 87.810%`), 3/8 not counted (incomplete / overdue / no qualified), CCD `-10.0 pp` primary action | **READY** |
| **S02** (QA Lead changes & Not-counted) | Regression (`ccd -10.0 pp`), recovery (`frtb +12.0 pp`), flat (`var 0.0 pp`, `fix 0.0 pp`), non-comparable (`margin` no baseline, `ncd` interrupted, `dropcopy` overdue, `order-entry` no qualified) | **READY** |
| **S03** (Interrupted & first run) | `ncd-settlement-sit` (`#23811 -> #23812`: `10 + 2 + 8 = 20`, RP native `failed=4`, delta withheld) + `margin-validation-uat` (`#23813`: 28/30, `changePp: null`) | **READY** |
| **S04** (Later-page roundtrip 25/100) | `ccd-regression-sit` `#23808` has `250` total failures / `205` `ti001` failures (`>= 201`), verified later-page samples `#613157` (`ccd::case-0195`) and `#613210` (`ccd::case-0248`) | **READY** |
| **S05** (Long names, logs & unreachable ref) | `#613192` persisted untruncated (`378`-char name, `6,147`-char log, reachable fixture ref) + `#613193` unreachable synthetic ref | **READY** |
| **S06** (Dual-case similar error & insufficient C) | Case A (`#613172`) & Case B (`#613173`) share exact assertion headline with distinct identity/source/input/arithmetic (`-31,500` vs `-360,000`); Case C (`#613207`) has `codeRef: null` & insufficient-evidence trace | **READY** |
| **S07** (Healthy / zero-counted / ties boundary) | `fix-gateway-uat` provides live healthy cohort; existing deterministic fixtures & scope profiles cover zero-counted and tied-priority boundaries per §S07 | **READY** |
| **S08** (Large-history observed-only + 2,000-case scale) | Read-only `superadmin_personal` confirmed intact at **`4,071` launches** (`0` synthetic contamination) + 2,000-case `ccd-regression-sit` | **READY** |

---

## 6. Gate Conclusion

**`DATA-READY: PASS`** — Generation `qi-craft-uat-20261219-g2` (anchor `2026-12-19T02:35:00Z`, `Asia/Shanghai`) satisfies all Phase 1 raw-RP-API reconciliation, identity stability, long-content persistence, isolation, and resume/refresh idempotency gates (`36/36` checks passed, `0` discrepancies, `0` secret leaks in artifacts). Phase 2 field investigations on this frozen generation are cleared to begin.
