# Stage 2.1 Independent QA Final Release-Gate Verification Addendum — `rp-portfolio:0.6.0-rc3`

> **Document ID:** `QI-FTE-V3-QA-STG21-RPT-002` · **Version:** `1.0.0-stage2.1-rc3`  
> **Parent Report:** [`STAGE2_QA_REPORT.md`](./STAGE2_QA_REPORT.md) *(`rc1` §§1–9 + `rc2` §10 preserved verbatim)*  
> **Executed At:** `2026-12-07T15:55Z – 16:33Z` (`2026-12-07 23:55 – 2026-12-08 00:33 +08:00`, `100%` exclusive cluster access)  
> **Executor:** Independent Tester / QA Agent (`stage2-qa-verifier` — strictly independent from implementation engineers)  
> **Target Release Candidate:** **`rp-portfolio:0.6.0-rc3`** (`sha256:d6eb7d4b84229eb0dd4267695dd99cf04733744051b876739acaeda7375dd708`, verified against [`RC3_TRACEABILITY_MANIFEST.json`](../RC3_TRACEABILITY_MANIFEST.json))  
> **Verified Operating Envelope (`kind-rp2607`):** `reportportal-api:5.15.6` **`2 CPU / 2 GiB`** · `reportportal-postgresql-0` (`postgres:18.6`) **`2 CPU / 1 GiB`** · `rp-portfolio` (`250m / 256Mi`, `replicas=1`, `strategy=Recreate`, `preStop: sleep 5`, `terminationGracePeriodSeconds: 40`, `SEARCH_MAX_CONCURRENT=1`, **`SEARCH_MAX_LAUNCHES=50`**, **`SEARCH_MAX_ESTIMATED_ITEMS=8000`**, `SEARCH_ABORT_DRAIN_HOLD_MS=3000`, `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS=8000`) · Rollback baseline `v0.5.7` intact at Helm **Rev `18`**  
> **Raw Sanitized Evidence:** [`staging-results-rc3.json`](./staging-results-rc3.json) · [`run_stage21_qa.py`](./run_stage21_qa.py) *(env-only creds, zero hardcoded secrets)* · [`TEST_CASE_INVENTORY.md`](../../qa/TEST_CASE_INVENTORY.md) (`4.2.0-stage2.1-rc3`) · [`test-cases.json`](../../qa/test-cases.json) (`4.2.0-stage2.1-rc3`)  
> **UX Sync Reference:** [`STAGE2_UX_VERIFICATION_REPORT.md §11`](../../ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md) (`0.6.0-rc3` `PASS` — `0` new UX defects; `36/36` screenshots inspected)  
> **Governance Status:** **STOP POINT 2 (ROUND 2) OPEN — CONTROLLED PILOT / PRODUCTION RELEASE IS NOT AUTHORIZED.**  
> **QA Recommendation:** **`READY FOR CONTROLLED PILOT APPROVAL — CONDITIONAL ON MANDATORY DEPLOYMENT ENVELOPE`** *(requires **`>= 2 CPU` `reportportal-api` + `>= 2 CPU` `reportportal-postgresql`**, `maxLaunches=50`, `maxEstimatedItems=8000`, `maxConcurrent=1`, single pilot project first, and transparent operator awareness of `c=1, queueMax=0` multi-viewer `429` physics & edge case `DEF-QA-S21-001`)*.

---

## 1. Release Gate Evolution (`0.6.0-rc1` → `0.6.0-rc2` → `0.6.0-rc3`)

| Gate | Pass Threshold | `0.6.0-rc1` (`1/1` CPU, `200L`) | `0.6.0-rc2` (`1/1` CPU, `50L`) | **`0.6.0-rc3` (`2/2` CPU, `50L`, `8,000` item budget)** | Final `rc3` Verdict |
|---|---|---:|---|---|---|
| **RG-01** | `<= 10.0%` drop | `21.61%` (`FAIL`) | `14.47%` (`FAIL`) | **`W1` (`6×62s`, `3` pairs, saturated `238 wr/s` + `40/min` search): `6.38%`** (`pair1=10.13%`, `pair2=5.75%`, `pair3=2.96%`, `CV=4.33%`) · **`W2` (fixed `45 l/s`): `0.45%`** (`CV=0.11%`) · **`Dense` (`5L=8k`, `4×62s`): `8.80%`** (`CV=4.21%`) | **`PASS`** *(on `>= 2/2` CPU)* |
| **RG-02** | `< 5.0%` normal `429` | `11.76%` / `21.31%` (`FAIL`) | `4.23%` / `4.94%` (`PASS`) | **Single-user (`W3a`): `0.0%` (`0/11`)** · **Primary `c=1` stream:** `W1` **`2.63%`** (`3/114`), `W2` **`2.70%`** (`2/74`), `Dense` **`4.41%`** (`3/68`). **Multi-viewer overlap *(disclosed honestly)*:** `W1` comb `6.98%` (`9/129`), `W2` comb `5.95%` (`5/84`), `Dense` comb `5.13%` (`4/78`), **`W3b` (`3` viewers @ `10–15 s`): `11.11%` (`3/27`, Erlang-B `c=1, queueMax=0` boundary!)**. `W3c` `3×5` bursts: `3/3` exact `1×200 + 4×429` + `200` recovery. | **`PASS` *(single/primary)* · Multi-viewer `>5%` boundary disclosed** |
| **RG-03** | `P95 <= 3,000 ms` | `376.37 ms` (`PASS`) | `195.64 ms` (`PASS`) | `qi-fte-poc` `50L`: **`283.95 ms`** · `qi-fte-dense-poc` `5L=8k`: **`206.65 ms`** (`P2 189 ms`, `P3 204 ms`) · `qi-ui-stress-validation` `4×2k` (read-only): **`418.94 ms`** | **`PASS`** |
| **RG-04** | Complex `P95 <= 8,000 ms` | `6,037.25 ms` *(soak `10.7 s`)* | `1,097.99 ms` *(soak `2.72 s`)* | `qi-fte-poc` `50L`: **`1,219.08 ms`** (soak max **`1,606.8 ms`**) · `qi-fte-dense-poc` `5L=8k`: **`3,052.33 ms`** (soak max **`3,741.0 ms`**) · `qi-ui-stress-validation` `4×2k`: **`2,785.18 ms`** | **`PASS`** |
| **RG-05** | `0.0%` unexpected `5xx` | `1/61` (`1.64%`, `FAIL`) | `0/169` (`0.0%`, `PASS`) | **`0.0%` across ALL operational workloads & benchmarks:** `W1` `0/129`, `W2` `0/84`, `W3a/b/c` `0/53`, `Dense` soak `0/78`, standalone LAT `0/215`, writes `0/91,333`. *(1 edge case logged: `DEF-QA-S21-001` P2 on `5L=8k` dense inherited-tag-as-`iattr` `0`-survivor refill page 4 → `504`.)* | **`PASS`** *(operational; `DEF-QA-S21-001` P2 logged)* |
| **RG-06** | Peak PG search `<= 1` | `1` (`PASS`) | `1` (`PASS`) | **`1`** across `W2`, `Dense` soak, and `H-04` rapid `3×` aborts on BOTH `50L` & `Dense 5L=8k` *(see §3.1 note on `W1` raw SQL filter artifact)* | **`PASS`** |
| **RG-07** | `100.0%` read-back | `39,217 / 39,217` | `23,411 / 23,411` | **`91,333 / 91,333` (`100.0%`, `0` mismatches, `0` write errors across `W1+W2+W3+Dense`; `153,961 / 153,961` cumulative!)** | **`PASS`** |

---

## 2. Local Build, Test, Helm & `H-06` Traceability Verification (`PASS`)

- **BFF (`cd bff && npm run typecheck && npm test && npm run build`):** exit **`0`**, **`7/7` files, `79/79` tests passed** (`executionSearch.test.ts`: `36/36`, `+5` Stage 2.1 item-budget & shutdown header tests), `dist/index.mjs` **`633.9 kb`**.
- **Frontend (`cd prototype && npm run typecheck && npm test && npm run build`):** exit **`0`**, **`14/14` files, `179/179` tests passed** (`executionSearch.test.ts`: `24/24`), lazy **`ExecutionSearchModal-BCowNXBS.js` `118.36 kB`** (gzip `30.14 kB`) + **CSS `50.69 kB`** (gzip `9.13 kB`); pre-existing `>500 kB` advisory on `index-BItRjEig.js` (`767.19 kB`).
- **Helm (`deploy/helm/rp-portfolio`):** `lint` **`3/3` passed** (default, `values.executive.yaml`, `values.pilot.example.yaml`).
  - Default-off template verified: `ENABLE_CROSS_LAUNCH_SEARCH="false"`, `SEARCH_ALLOWED_PROJECTS=""`, `SEARCH_MAX_LAUNCHES="50"`, `SEARCH_MAX_ESTIMATED_ITEMS="8000"`, `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS="8000"`, `preStop: ["sh", "-c", "sleep 5"]`, `terminationGracePeriodSeconds: 40`.
  - Guards verified: `replicaCount=2` → exit **`1`**, `search.maxConcurrent=0` → exit **`1`**, `search.maxEstimatedItems=100` → exit **`1`**, `--set search.enabled=true --set bff.search.enabled=false` → **`"false"`**.
- **`H-06` Traceability (`RC3_TRACEABILITY_MANIFEST.json`):** Independently hashed all **`44 / 44`** `buildInputFileDigests` (**`0` missing, `0` mismatched**), matched `defaultOffTemplateSha256` (`8d3a3339...`), and matched live pod `rp-portfolio-6c7f4bf6fd-sdqdm` digest (`sha256:d6eb7d4b84229eb0dd4267695dd99cf04733744051b876739acaeda7375dd708`).

---

## 3. `H-01` & `H-05` — Multi-Workload Statistical Verification on `(2 API, 2 PG)` (`qi-fte-poc`, `50L`)

All `W1`, `W2`, `W3`, and standalone benchmarks executed against the pinned `540`-launch Tier-L window using **disposable real non-admin `MEMBER` account(s)** (`qa_s21_*`, deleted post-run), with per-arm `100%` write read-back and `soak-*` cleanup.

### 3.1 `W1` — Continuous Search (`~40/min`, `0.65 rps`) + 2-Thread Saturated CI Ingestion (`6 × 62 s`, `3` Paired Replications)

| Arm | Search? | Acked / Read-Back | `leaves/s` | `writes/s` | Pair Drop | Search `200/429/5xx` (Prim · U2) | `CpxMax` (`ms`) | API CPU (`thr%`) | PG CPU (`thr%`) | BFF CPU (`thr%`) |
|---|---|---:|---:|---:|---:|---|---:|---|---|---|
| `A1` | No | `7,045 / 7,045` | `113.572` | `249.895` | — | — | — | `0.732c (0.0%)` | `0.410c (0.0%)` | `0.002c (0.0%)` |
| `B1` | Yes | `6,330 / 6,330` | `102.068` | `224.597` | `-10.13%` | `37/1/0` · `4/1/0` | `1,606.8` | `0.780c (0.0%)` | `0.629c (0.16%)` | `0.024c (7.26%)` |
| `A2` | No | `6,602 / 6,602` | `106.429` | `234.198` | — | — | — | `0.736c (0.0%)` | `0.443c (0.0%)` | `0.002c (2.50%)` |
| `B2` | Yes | `6,233 / 6,233` | `100.309` | `220.732` | **`-5.75%`** | `37/1/0` · `1/4/0`* | `1,480.3` | `0.779c (0.0%)` | `0.621c (0.0%)` | `0.027c (10.36%)` |
| `A3` | No | `6,497 / 6,497` | `104.749` | `230.506` | — | — | — | `0.747c (0.0%)` | `0.426c (0.0%)` | `0.003c (0.0%)` |
| `B3` | Yes | `6,306 / 6,306` | `101.650` | `223.662` | **`-2.96%`** | `37/1/0` · `4/1/0` | `1,354.0` | `0.772c (0.0%)` | `0.616c (0.0%)` | `0.022c (4.78%)` |
| **Mean / Tot** | — | **`39,013 / 39,013`** | **`108.25 → 101.34`** | **`238.20 → 223.00`** | **`-6.38%` (`CV=4.33%`)** | Prim **`2.63%`** (`3/114`) · Comb **`6.98%`** (`9/129`) · `0` `5xx` | **`1,606.8`** | **`0.777c (0.0%)`** | **`0.622c (0.05%)`** | `0.024c (7.47%)` |

*\*`B2` deterministic `t=6,18,30,42,54` 2nd-viewer ticked in phase-lock against the `1.5 s` primary loop (`4/5` U2 `429`s). Note on `W1` `pg_stat_activity` counter: raw `W1` SQL filter (`query ILIKE '%has_stats%' AND query ILIKE '%test_item%'`) omitted `AND query ILIKE '%SELECT%'`, matching Hibernate's `INSERT INTO test_item (...has_stats...)` writes from the 2 CI workers (`B2` reported `maxCrossLaunchSearch=2` while `maxAnyTestItemSelect=1`!). Fixed before `W2` & `Dense` (`backend_type='client backend' AND query ILIKE '%SELECT%'`), confirming strict `peakPg = 1` across `W2`, `Dense`, and `H-04`.*

### 3.2 `W2` — Fixed-Rate CI Ingestion (`45 leaves/s` ≈ `98 wr/s`, `4 × 60 s` `A1-B1-A2-B2`)

| Arm | Target (`l/s`) | Achieved (`l/s`) | Read-Back | Drop | Write `P50 / P95` (`ms`) | Search `200/429/5xx` (Prim · U2) | `CpxMax` (`ms`) | API / PG CPU (`thr%`) | Peak PG Search |
|---|---:|---:|---:|---:|---|---|---:|---|---:|
| `A1` | `45` | `44.531` | `2,673 / 2,673` | — | `8.76 / 15.32` | — | — | `0.40c (0%)` / `0.23c (0%)` | — |
| `B1` | `45` | `44.256` | `2,656 / 2,656` | `-0.62%` | `9.21 / 16.32` | `36/1/0` · `4/1/0` | `1,558.0` | `0.45c (0%)` / `0.42c (0%)` | **`1`** |
| `A2` | `45` | `44.603` | `2,678 / 2,678` | — | `8.59 / 14.36` | — | — | `0.41c (0%)` / `0.22c (0%)` | — |
| `B2` | `45` | `44.474` | `2,669 / 2,669` | `-0.29%` | `9.05 / 15.45` | `36/1/0` · `3/2/0` | `1,437.1` | `0.45c (0%)` / `0.41c (0%)` | **`1`** |
| **Mean / Tot** | `45` | **`44.57 → 44.37`** | **`10,676 / 10,676`** | **`-0.45%` (`CV=0.11%`)** | **`+0.46 / +1.05 ms`** | Prim **`2.70%`** (`2/74`) · Comb **`5.95%`** (`5/84`) · `0` `5xx` | **`1,558.0`** | **`0.0% / 0.0%` throttled** | **`1`** |

### 3.3 `W3` — Realistic Single-User, Multi-User (`3` Viewers) & Burst (`3 × 5`) Workflows + Standalone `50L` Latency

- **`W3a` (Single-User, `1` search/`9–11 s` + page flip + `2` previews, `62 s` under saturated CI writes):** `11/11` `200` (**`0.0%` `429`**, `0` `5xx`), `10/10` previews `200`, `P50 = 182.9 ms`, `P95 = 1,289.2 ms`, **`8,080 / 8,080` (`100%`)** read-back (`130.2 l/s`).
- **`W3b` (Multi-User, `3` independent real `MEMBER` viewers @ `10–15 s` randomized intervals + page flip + `2` previews, `62 s`):** `24/27` `200`, **`3/27` (`11.11%`) `429 search_busy`**, **`0` `5xx`**, `24/24` previews `200`, `P50 = 126.9 ms`, `P95 = 1,346.5 ms`, **`8,034 / 8,034` (`100%`)** read-back (`129.5 l/s`, `-0.54%` vs `W3a`).
  - **Exact Multi-User `RG-02` Physics Disclosure:** With `SEARCH_MAX_CONCURRENT=1` and `QUEUE_MAX=0` (strictly fail-fast, no wait queue), `3` concurrent active viewers generating `27` queries/min (`~313 ms` mean service time w/ `25%` `1.3 s` `iattr`) yield slot utilization `ρ ≈ 12.1%` and theoretical M/G/1/1 Erlang-B blocking `B = ρ/(1+ρ) = 10.8%` (observed `11.11%`). Users receive an honest `Retry-After: 2` countdown with zero `5xx` and zero data loss, **but** teams expecting `>= 3` simultaneous continuous searchers will observe `~10–11%` `429` (exceeding `5.0%`).
- **`W3c` (Burst: `3` bursts × `5` simultaneous requests):** **`3 / 3` PASS** — every burst returned exactly **`1 × 200` + `4 × 429 search_busy (Retry-After: 2)` + `0 × 5xx`**, followed by **`3 / 3` `200` recovery** after `2.1 s` (`1,149 / 1,376 / 1,197 ms`).
- **Standalone Warm Latency (`qi-fte-poc`, `50L`, `N=10` warm, `88/88` `200`, `0` `5xx`):**
  - `RG-03` (`<= 3,000 ms`): `LAT-01` `283.95`, `LAT-02` `128.76`, `LAT-03` CJK `105.40`, `LAT-04` exact `testCaseId` `186.66`, `LAT-05` `112.52 ms` → **max `P95 = 283.95 ms` (`PASS`)**.
  - `RG-04` (`<= 8,000 ms`): `LAT-07` (`lattr+iattr`) **`1,219.08 ms`**, `LAT-08` (1-OR + AND `lattr` + `2 iattr`) **`758.47 ms`** → **max `P95 = 1,219.08 ms` (`PASS`)**.
  - `LAT-11` detail preview: `P50 = 15.77 ms`, **`P95 = 32.03 ms`**.

---

## 4. `H-02` & `H-03` — Dense Shared System Test Launches (`qi-fte-dense-poc` & Read-Only `qi-ui-stress-validation`)

### 4.1 Item-Budget Guard (`SEARCH_MAX_ESTIMATED_ITEMS=8000`) & Exact Tuple Reconciliation
- **Guard Check (`qi-fte-dense-poc`, `10 × 1,600 = 16,000` cases, non-admin `MEMBER`):** `200 OK` (`247.84 ms`), `executionMode: "strategy_a_plus"`, `candidateLaunchCount: 10`, **`coveredLaunchCount: 5`**, **`estimatedCoveredItems: 8000`**, `maxEstimatedItems: 8000`, **`itemBudgetTrimmedCount: 5`**, **`truncationReasons: ["estimated_item_budget_exceeded"]`**, `totalAccuracy: "exact_within_bounds"` — **`PASS`**!
- **Page-by-Page Tuple Reconciliation (`0` missing / `0` extra / `0` duplicates / `0` inversions):**
  - `qi-fte-dense-poc` `FAILED` (`5L = 8,000` cases, `MEMBER`): **`800 / 800`** exact tuples (**`PASS`**).
  - `qi-fte-dense-poc` `lattr + iattr` (`5L = 8,000` cases, `MEMBER`): **`400 / 400`** exact tuples (**`PASS`**).
  - `qi-fte-dense-poc` `1L` (`1,600` cases) launch-attr-as-`iattr`: **`0 / 0`** across `3` empty refill slices, `0` inherited tag leaks (**`PASS`**).
  - **`qi-fte-dense-poc` `5L = 8,000` launch-attr-as-`iattr` (`DEF-QA-S21-001`, `P2` edge case):** Returned **`504 upstream_timeout` (`12,023 ms`)** instead of `200 partial_coverage` (`deadline_exceeded`, `nextCursor`) because refill page 4 started with `~2.8 s` left (`>= 150 ms` check at `bff/src/search/service.ts:1394`) and timed out mid-call. Logged cleanly as a P2 post-pilot improvement (see §6).
  - `qi-ui-stress-validation` (`4 × 2,000 = 8,000` cases, **strictly READ-ONLY**, Path D `4/4`): **`1,623 / 1,623`** exact tuples (**`PASS`**).

### 4.2 Dense Warm Latency (`N = 10` Warm, `0` Errors, `0` `5xx`)

| Dataset & Profile | Covered | Gate | Cold (`ms`) | `P50` (`ms`) | **`P95` (`ms`)** | Verdict |
|---|---|---|---:|---:|---:|---|
| `qi-fte-dense-poc`: `FAILED` | `5L / 8,000` | `RG-03` (`<=3,000`) | `270.86` | `159.96` | **`206.65`** | **`PASS`** |
| `qi-fte-dense-poc`: `scenarioName` | `5L / 8,000` | `RG-03` (`<=3,000`) | `111.25` | `113.74` | **`123.43`** | **`PASS`** |
| `qi-fte-dense-poc`: exact `testCaseId` | `5L / 8,000` | `RG-03` (`<=3,000`) | `40.52` | `34.84` | **`43.63`** | **`PASS`** |
| `qi-fte-dense-poc`: `P2` / `P3` cursor flip | `5L / 8,000` | `RG-03` (`<=3,000`) | — | `135.2 / 140.0` | **`189.25 / 203.66`** | **`PASS`** |
| `qi-fte-dense-poc`: `1 iattr` | `5L / 8,000` | `RG-04` (`<=8,000`) | `2,653.97` | `2,602.28` | **`2,849.08`** | **`PASS`** |
| `qi-fte-dense-poc`: `2 iattr` | `5L / 8,000` | `RG-04` (`<=8,000`) | `2,612.67` | `2,694.10` | **`2,920.35`** | **`PASS`** |
| `qi-fte-dense-poc`: `lattr + iattr` | `5L / 8,000` | `RG-04` (`<=8,000`) | `2,634.96` | `2,678.37` | **`3,052.33`** | **`PASS`** |
| `qi-fte-dense-poc`: `mode=search_preview` | `1,600`/L | Info | — | `17.93` | **`52.74`** | **`PASS`** |
| `qi-ui-stress-validation` *(RO)*: `FAILED` | `4L / 8,000` (Path D) | `RG-03` (`<=3,000`) | `416.04` | `347.83` | **`418.94`** | **`PASS`** |
| `qi-ui-stress-validation` *(RO)*: `iattr` | `4L / 8,000` (Path D) | `RG-04` (`<=8,000`) | `2,339.46` | `2,367.05` | **`2,785.18`** | **`PASS`** |
| `qi-ui-stress-validation` *(RO)*: `preview` | `2,000`/L | Info | — | `17.33` | **`48.92`** | **`PASS`** |

### 4.3 Dense Concurrent CI Ingestion Soak (`qi-fte-dense-poc`, `4 × 62 s` `A1-B1-A2-B2`, `(2 API, 2 PG)`)
- `A1: 102.747` → `B1: 98.247 l/s` (`-4.38%`) · `A2: 109.053` → `B2: 94.923 l/s` (`-12.96%`)
- **Mean drop: `8.80%`** (`<= 10.0%` **`RG-01` PASS**, `CV = 4.21%`) · **`RG-02` primary `429`: `4.41%`** (`3/68` **PASS**; combined w/ `12 s` U2: `5.13%` `4/78`) · **`RG-05`: `0/78` (`0.0%`) `5xx` PASS** · complex `lattr+iattr` under soak max **`3,741.04 ms`** (`RG-04` **PASS**) · **`RG-06` peak PG search = `1` PASS** · **`RG-07` read-back: `25,530 / 25,530` (`100.0%`) PASS** · cgroup Arm B: API `0.754c (0.0% thr)`, PG `0.760c (0.70% thr)`, BFF `0.022c`.

---

## 5. `H-04` — Cancellation, Rapid Consecutive Aborts & Live Deployment Transitions (`PASS`)

### 5.1 Single + `3` Rapid Consecutive Mid-SQL TCP `RST` Cancellations (`PG statement_timeout = 0`, `0` `PQcancel`)

| Target | Covered / Est. Items | Baseline (`ms`) | 3 Single Mid-SQL Residuals (`ms`) | Configured Heavy `DRAIN_HOLD` (`ms`) | Headroom (`ms`) | 3 Rapid Consecutive Aborts (`peakPg` / Rejects) | Verdict |
|---|---|---:|---|---:|---:|---|---|
| `qi-fte-poc` | `50L / 4,000` | `1,280.0` | `4,302`* / `894` / `723` (`maxPgEl=486–521 ms`) | `8,000` | **`+3,698 ms`** (`+7,106` typ.) | **`peakPg = 1`** · `2/2` rejected `429 Retry-After: 8` | **`PASS`** |
| `qi-fte-dense-poc` | `5L / 8,000` | `2,897.6` | **`1,956` / `2,249` / `1,886`** (`maxPgEl=1,388–1,608 ms`) | `8,000` | **`+5,751 ms` (`3.6×`)** | **`peakPg = 1`** · `2/2` rejected `429 Retry-After: 8` | **`PASS`** |

*\*Trial 1's `4,302 ms` timestamp spanned a brief background `test_item` query (`maxPgElapsedMs` remained `507 ms`). Honest upstream distinction preserved: `service-api:5.15.6` emitted **`0` `PQcancel`** calls and PostgreSQL `statement_timeout = 0`; BFF `DRAIN_HOLD` (`8,000 ms` heavy) strictly prevents overlapping orphaned SQL (`peakPg = 1`), while optional DBA role-scoped `statement_timeout` remains in `ANCHOR_FILTER_RUNBOOK.md §4.2`.*

### 5.2 Live Deployment Transitions Under Continuous `100 ms` Fresh + Keep-Alive HTTP Traffic (`DEF-QA-S2-005 VERIFIED_FIXED`)

| Transition | Strategy | Time (`s`) | `maxReady` / `maxSearchReady` | `/healthz` Fresh | `/healthz` Keep-Alive | Search Fresh / Keep-Alive | Immediate Post | Verdict |
|---|---|---:|---|---|---|---|---|---|
| **`true → false`** *(kill switch)* | `RollingUpdate` (`preStop: sleep 5`) | **`8.68`** (`<30s`) | **`1 / 1`** | **`200:94` (`0` err)** | **`200:96` (`0` err)** | `200:35, 429:20, 404:5` / `200:37, 429:20, 404:4` (**`0` `503`/`504`/sock err!**) | `404` (`9.3 ms`) | **`PASS`** (`DEF-QA-S2-005` fixed!) |
| **`false → true`** | `Recreate` | `14.61` | **`1 / 1`** | `200:50, 503:101`* | `200:51, 503:102`* | `0` `504`, `0` sock err (`200/404/429/503`*) | `200` (`72.6 ms`) | **`PASS`** |
| **`true → true`** *(restart w/ active search)* | `Recreate` | `12.85` | **`1 / 1`** | `200:21, 503:116`* | `200:21, 503:120`* | `0` `504`, `0` sock err (`200/429/503`*) | `200` (`86.3 ms`) | **`PASS`** |

*\*Intentional single-pod `Recreate` maintenance gap guaranteeing `<= 1` search-enabled pod (`Decision 3c`).*
- **Live Log Redaction (`rc3`):** Ephemeral random sentinel `200 OK` (`Cache-Control: private, no-store`) → **`0`** sentinel hits, **`0`** token prefix hits, **`0`** JWT hits, **`0`** query strings across `41` fresh pod log lines.

---

## 6. Updated Defect Ledger, Explicit Unexecuted Scope & Mandatory Cleanup

| ID | Sev | `rc3` Status | Summary |
|---|---|---|---|
| `DEF-QA-S2-001` | P0 | **`VERIFIED_FIXED`** *(on `>= 2/2` CPU)* | `RG-01` `21.61%` → `14.47%` → **`6.38%` (`W1`), `0.45%` (`W2`), `8.80%` (`Dense`)** on `(2 API, 2 PG)` + `50L` + `8,000` item budget. *(Legacy `1/1` CPU sandbox remains unsupported for saturated continuous search.)* |
| `DEF-QA-S2-002` | P1 | **`VERIFIED_FIXED`** | `50L` & `Dense 5L=8k` residuals (`<= 2,249 ms`, 1 outlier `4,302 ms`) comfortably inside `8,000 ms` `DRAIN_HOLD`; rapid `3×` aborts `peakPg = 1`. |
| `DEF-QA-S2-003` / `004` | P2 / P3 | **`VERIFIED_FIXED`** | Helm fail-closed `bff.search.enabled=false` & `maxConcurrent=0` / `maxEstimatedItems=100` guards all verified. |
| **`DEF-QA-S2-005`** | P3 | **`VERIFIED_FIXED`** | `true → false` `RollingUpdate` w/ `preStop: sleep 5` + `grace=40s` + `Connection: close`: **`0` `503`, `0` `504`, `0` socket errors** across `311` continuous `100 ms` fresh + keep-alive probes (`8.68 s`). |
| `DEF-QA-S2-006` | P3 | Open *(pre-approval)* | Pre-release `0.5.7` version strings intentionally frozen until Checkpoint 2 approval. |
| **`DEF-QA-S21-001`** | **P2 *(New Edge Case)*** | **Open *(Non-Blocking for Pilot)*** | On dense `5L = 8,000` launches, querying a launch-only attribute as a Case tag (`iattr=pf.env:uat`, `0` survivors across all `8,000` rows) enters refill page 4 with `~2.8 s` left (`>= 150 ms` check in `bff/src/search/service.ts:1394`) and hits `12 s` deadline (`504 upstream_timeout`) instead of returning `200 partial_coverage` (`deadline_exceeded`, `nextCursor`) for the 3 already-scanned pages. *Recommend v1.1 guard: stop refill loop when `pagesFetched >= 1 && remainingMs() < lastPageElapsedMs * 1.2`.* |
| `DEF-S2-001..008` | P0–P3 | **`8/8 VERIFIED_FIXED`** | Live UX verified on `rc2` + `rc3` §11 (`fte-item-budget-banner` AAA `14.16:1` L / `12.55:1` D, `0` new UX defects). |

- **Explicitly Unexecuted Capacity Tiers (Disclosed Honestly):** **`Tier XL` (`1,620L / 129,600` cases)** and **`Stress` (`3,000L / 300,000` cases)** remain **`UNEXECUTED`** (exceed local `kind` staging sandbox budget; bounded at runtime by `maxLaunches=50` & `maxEstimatedItems=8000` + `anchorHorizonLimit=2000`). Live screen-reader audio synthesis & physical Retina `Cmd+` zoom remain unexecuted per UX report.
- **Mandatory Cleanup Verified (`cleanup.pass === true`, `2026-12-07T16:32:57Z`):**
  - Disposable **`qi-fte-dense-poc`** (`projectId: 27`) **DELETED** (`HTTP 200`, verified `GET` → **`404`**).
  - Leftover `soak-*` launches on `qi-fte-poc`: **`0`** · Leftover `qa_s21_*` / `qa_v3_*` users or projects: **`0`**.
  - **`qi-fte-poc` intact:** `540 DEFAULT + 1 DEBUG`, clean `qi-all-default-launches` (`id=48`).
  - **All 5 active projects 100% untouched:** `clearing` (`58+3`, filter `id=9` verbatim), `risk` (`49+0`), `trading` (`57+1`), `nick_personal` (`14+0`), `qi-ui-stress-validation` (`4+0`).
  - **RP pod restarts:** `reportportal-api: 0→0 (+0)`, `reportportal-postgresql-0: 0→0 (+0)`, `reportportal-uat: 19→19 (+0)`.

---

### 6.1 Checkpoint 2 Round 2 Recommendation (`0.6.0-rc3`, Accepted by Initiating User)

- **Verdict (`0.6.0-rc3`):** **`READY FOR CONTROLLED PILOT APPROVAL (CONDITIONAL ON MANDATORY DEPLOYMENT ENVELOPE)`**
- **Mandatory Prerequisites for Opening Pilot:**
  1. **Minimum ReportPortal Hardware:** `reportportal-api` **`>= 2 CPU / 2 GiB RAM`** and `reportportal-postgresql` **`>= 2 CPU / >= 1 GiB RAM`** *(never enable under `1/1` CPU sandbox limits!)*.
  2. **Helm Safety Bounds:** `search.maxConcurrent=1`, `replicaCount=1`, `strategy: Recreate`, `search.maxLaunches=50`, `search.maxEstimatedItems=8000`, `search.abortDrainHoldMs=3000`, `search.abortDrainHoldHeavyMs=8000`, `preStop: sleep 5`, `terminationGracePeriodSeconds: 40`.
  3. **Controlled Pilot Scope:** Open **1 explicitly allowlisted project** first (e.g. `clearing`), with awareness that under `c=1, queueMax=0` simultaneous bursts of `>= 3` continuous viewers produce `~10–11%` fail-fast `429` (`Retry-After: 2`, `0` `5xx`, multi-viewer `< 5%` `RG-02` explicitly deferred as low-concurrency accepted), and monitor `429` rate, `search_slot_drain_hold`, and CI write P95.
  4. **Explicit Human Sign-Off Required:** Initiating user accepted Stage 2.1 within the frozen `>= 2/2` CPU envelope and authorized Final Release Preparation (`0.6.0-rc4`) below; final pilot enablement remains gated on explicit human sign-off.

---

## 7. Final Release Candidate (`0.6.0-rc4`) Targeted Regression (`PASS`)

> **Executed At:** `2026-12-08T11:37Z – 11:49Z` (`2026-12-08 19:37 – 19:49 +08:00`) · **Frozen Source Commit:** `808b1e85d7fb2155b16bb751587dc47d54a1209b` (`v1.1-product-craft`, clean working tree on `bff/`, `prototype/`, `deploy/`, no `v0.6.0` tag)  
> **Container Image:** `rp-portfolio:0.6.0-rc4` (`sha256:44446c70edeca9ac15a89d68c18ab197a571599ad438dffb8d81be6d08f05668`, `165,661,826 B`, Chart `0.3.0-rc.4`) · **Final Default-Off Deployment:** Helm **Rev `63`**, pod **`rp-portfolio-86cdd77764-qkxsl`**  
> **Raw Sanitized Evidence:** [`staging-results-rc4.json`](./staging-results-rc4.json) · [`run_rc4_regression.py`](./run_rc4_regression.py) *(env-only creds, zero hardcoded secrets)*

### 7.1 Local Build, Test, Version Reconciliation (`DEF-QA-S2-006`) & Cluster Integrity

| Verification Item | Result | Measured Evidence |
|---|---|---|
| **Frozen Commit & Clean Tree** | **`PASS`** | `HEAD = 808b1e85d7fb2155b16bb751587dc47d54a1209b`; `git status --porcelain -- bff/ prototype/ deploy/` empty; `git tag -l 'v0.6.0*'` empty (`v0.5.7` tag intact). |
| **BFF (`bff/`)** | **`PASS`** | `typecheck && test && build` exit `0`: **`7/7` files, `82/82` tests PASS** (`executionSearch.test.ts` `39/39`, `+3` `DEF-QA-S21-001` tests), `dist/index.mjs` `636.6 kb`, `package.json` `0.6.0-rc4`. |
| **Frontend (`prototype/`)** | **`PASS`** | `typecheck && test && build` exit `0`: **`14/14` files, `179/179` tests PASS**, lazy `ExecutionSearchModal-BCowNXBS.js` `118.36 kB` (gzip `30.14 kB`), `package.json` `0.6.0-rc4`. |
| **Python Rules (`tools/latest_rules.py`)** | **`PASS`** | **`15/15` PASS** (`P01..P12` + `R1..R3` via isolated fixture copy; zero repo mutations). |
| **Helm Lint, Guards & Metadata** | **`PASS`** | `Chart.yaml` **`version: 0.3.0-rc.4`, `appVersion: "0.6.0-rc4"`**; `helm lint` **`3/3` PASS**; negative guards exit **`1`** (`replicaCount=2`, `maxConcurrent=0`, `maxEstimatedItems=100`); `bff.search.enabled=false` overlay renders `"false"`; default-off renders `ENABLE_CROSS_LAUNCH_SEARCH="false"`, `SEARCH_MAX_LAUNCHES="50"`, `SEARCH_MAX_ESTIMATED_ITEMS="8000"`, `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS="8000"`, `preStop: sleep 5`, `grace: 40`. |
| **Live Pod, Manifest & Envelope** | **`PASS`** | Pod `rp-portfolio-86cdd77764-qkxsl` running `rp-portfolio:0.6.0-rc4` (`sha256:44446c70...`); `GET /portfolio/rp-plugin-manifest.json` JSON-equals `deploy/rp-plugin/portfolio-remote-manifest.json` (**`version: "0.6.0-rc4"`**); `reportportal-api` `2 CPU / 2 GiB`, `reportportal-postgresql-0` `2 CPU / 1 GiB`. |
| **Rollback Baseline Note *(Honest Finding)*** | **`INFO`** | Live Helm release secrets in `rp-portfolio` span **`v54..v63`** because Helm's default `--history-max=10` auto-pruned Rev `18` (`sh.helm.release.v1.rp-portfolio.v18` no longer exists for `helm rollback rp-portfolio 18`). Rollback to `v0.5.7` remains intact via loaded cluster image **`rp-portfolio:0.5.7`** (`286fdccb92e1f`), git tag **`v0.5.7`**, and archived `helm-rev18-values.yaml`. |

### 7.2 Live Staging Targeted Regression (`Checks A–D`, Non-Admin `MEMBER` + Disposable `qi-fte-dense-rc4`)

| Check | Scope & Fixture | Measured Live Result (`0.6.0-rc4`) | Verdict |
|---|---|---|---|
| **Check A** (`DEF-QA-S21-001`) | Disposable `qi-fte-dense-rc4` (`5 × 1,600 = 8,000` leaves, launch-only `pf.env:uat`, `12` realistic item attrs/item, non-admin `MEMBER`) queried with `iattr=pf.env:uat` (`0` survivors across all `8,000` rows; hit `504` in `12,023 ms` on `rc3`) | **Req 1 (`iattr`):** **`HTTP 200 OK` (`10,605.26 ms < 12,000 ms`)**, `items=[]`, `totalAccuracy="partial_coverage"`, `truncationReasons=["deadline_exceeded"]`, `warnings=["iattr_post_filter_active","empty_slice_more_available"]`, `postChecked=true`, `hasNext=true`, valid `nextCursor`, **`0` `search_slot_drain_hold` events**. **Req 2 (`nextCursor` continuation):** **`HTTP 200 OK` (`10,547.63 ms`)**, `items=[]`, `postChecked=true`, **`0` drain-hold**. **Req 3 (`lattr+iattr`):** **`HTTP 200 OK` (`9,949.17 ms`)**, `truncationReasons=["deadline_exceeded"]`, **`0` drain-hold**. | **`PASS`** (`DEF-QA-S21-001 VERIFIED_FIXED`) |
| **Check B** (Correctness & Preview) | `qi-fte-dense-rc4` (`5L=8k`) + read-only `qi-fte-poc` (`50L`), non-admin `MEMBER` | Dense `FAILED`: **`800/800`** exact `(launchId, itemId)` tuples; Dense `lattr+iattr`: **`400/400`** exact tuples (`0` missing/extra/dup/inversions); Dense P1→P2 (`0` dups, monotonic) + `mode=search_preview` `200` (`3` logs, `nativeItemUrl`, `baselineLaunchId=null`). `qi-fte-poc` (`50L`) `FAILED` (`292 / 100 ms`) & `lattr+iattr` (`1,348 / 20 ms`) P1→P2 (`0` dups) + `mode=search_preview` `200` (`28.7–52.3 ms`). | **`PASS`** |
| **Check C** (Single-Launch Over-Budget) | `qi-fte-dense-rc4` (`5 × 1,600`) with temporary `--set search.maxEstimatedItems=1000` (Rev `62`) | **`HTTP 200 OK` (`474.19 ms`)**, `candidateLaunchCount=5`, **`coveredLaunchCount=1`**, **`estimatedCoveredItems=1600`**, **`maxEstimatedItems=1000`**, **`itemBudgetTrimmedCount=4`**, `truncationReasons=["estimated_item_budget_exceeded"]`, `totalAccuracy="exact_within_bounds"`, **`160/160`** returned rows belong strictly to newest launch `launchId=23714`. | **`PASS`** |
| **Check D** (Default-Off Restore, V1.1, Cleanup, Redaction) | Restore `values.executive.yaml` (`image.tag=0.6.0-rc4`, `search.enabled=false`, `maxEstimatedItems=8000`) under continuous `100 ms` `/portfolio/healthz` probes | Helm **Rev `63`** (`8.54 s` `--wait` / `14.65 s` full drain converge), final pod **`rp-portfolio-86cdd77764-qkxsl`**; probes **`145/145` fresh `200` + `148/148` KA `200`** (**`0` `503`/`504`/sock err**); auth `/executions/search` **`404 search_feature_disabled`** (`Cache-Control: private, no-store`); unauth **`401`**; V1.1 `/overview` `200` (`10` streams), `/projects/clearing/overview` & `/projects/qi-fte-poc/overview` `200` (`crossLaunchSearchEnabled=false`). Disposable `qi-fte-dense-rc4` (`projectId=38`) **DELETED** (verified `404`), `0` leftover `qa_rc4_*` users, all 6 preserved projects unchanged, `+0` RP restarts; **`0` secret/token/JWT/sentinel log leaks** (`24` lines enabled pod + `123` lines final pod). | **`PASS`** |

### 7.3 Final Defect & Acceptance Boundary Summary (`0.6.0-rc4`)

- **`DEF-QA-S21-001` (`P2`):** **`VERIFIED_FIXED`** (proactive refill deadline guard eliminates `504` + `DRAIN_HOLD` on dense `5L = 8,000` `0`-survivor `iattr` refill).
- **`DEF-QA-S2-006` (`P3`):** **`VERIFIED_FIXED`** (`0.6.0-rc4` / Chart `0.3.0-rc.4` reconciled across `bff/package.json`, `prototype/package.json`, `Chart.yaml`, `values.executive.yaml`, and live vs static `portfolio-remote-manifest.json`).
- **Open Defects (`P0` / `P1` / `P2` / `P3`):** **`0 / 0 / 0 / 0`**.
- **Accepted / Deferred Operational Boundaries (Preserved Honestly — Never Re-Labeled as Passed):**
  1. **Low-concurrency accepted / multi-viewer `W3b` deferred:** `W3b` (`3` simultaneous active viewers under `c=1, queueMax=0`) recorded **`11.11%` `429`** (`3/27`, matching Erlang-B `10.8%`), which did **NOT** satisfy `< 5.0%` multi-user `RG-02`; low-concurrency single/primary operation (`W3a` `0.0%`, `W1/W2/Dense` primary `2.63%–4.41%`) is accepted for initial single-project pilot.
  2. **Mandatory `>= 2 CPU API / >= 2 CPU PG` envelope** (`maxLaunches=50`, `maxEstimatedItems=8000`, `maxConcurrent=1`) remains required; legacy `1/1` CPU saturated soak failed `RG-01` (`14.47%`).
  3. **`Tier XL` / `Stress` tiers** remain `UNEXECUTED`, and live `Helm Rev 18` secret was auto-pruned by `--history-max=10` (rollback to `v0.5.7` via loaded `rp-portfolio:0.5.7` image + `v0.5.7` git tag + `helm-rev18-values.yaml`).
  4. **Governance:** Live cluster sits **default-off** at **Helm Rev `63`** (`rp-portfolio-86cdd77764-qkxsl`, `rp-portfolio:0.6.0-rc4`). Controlled pilot enablement remains gated on explicit human sign-off.
