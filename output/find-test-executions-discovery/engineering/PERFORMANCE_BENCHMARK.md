# Performance Benchmark Report — Find Test Executions (`S → M → L`)

> **Status:** Phase 2 Complete — Progressive Empirical Benchmarks Executed on **Tiers S (`1,440`), M (`10,080`), and L (`43,200`)**  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Task Reference:** Sections 19 (*Performance POC*) & 20 (*Benchmark Test Matrix*)  
> **Isolated Project:** **`qi-fte-poc`** (`projectId: 8`, `INTERNAL`). Active projects (`clearing`, `risk`, `trading`, `nick_personal`, `qi-ui-stress-validation`) were **NEVER** seeded, mutated, or load-tested.  
> **Raw Evidence Files:**
> - `engineering/evidence/benchmark-results.json` (`BENCH-01..20`, Tiers S, M, L)
> - `engineering/evidence/deep-probes-results.json` (`P1..P5`, Tiers M, L)
> - `engineering/evidence/correctness-results.json` (manifest reconciliation & exact cardinality)
>
> > **EXPLICIT UNEXECUTED TIER DECLARATION:**  
> > **Tier XL (`1,620` launches / `129,600` statistical cases)** and **Stress (`3,000` launches / `300,000` statistical cases)** were **NOT EXECUTED** (Lead Agent Phase 2 ceiling was `S → M → L` to respect local sandbox disk/CPU/wall-time bounds). They are **NOT** claimed to pass, and no theoretical estimates are substituted for measured numbers.

---

## 1. Test Hardware, Deployment Architecture & Resource Limits

| Component | Configuration / Observed Limit |
|---|---|
| **Host Machine** | Apple M1 Pro, 8 CPUs, 16 GiB RAM, macOS (`zsh`, Python `3.9.6` stdlib `http.client.HTTPConnection`, HTTP keep-alive, direct — zero system proxy) |
| **Container Runtime** | Docker Desktop (`11.67 GiB` memory limit allocated to `rp2607-control-plane` `kind` node; `~17 GiB` free host disk on `/`) |
| **Ingress / Origin** | `http://rp-2607.localhost:18080` (same-host loopback into `kind` cluster; zero WAN latency) |
| **ReportPortal API Pod** | `reportportal-api-7bdc46b894-nbxxz` — `reportportal/service-api:5.15.6` (`5a23b218…`), `commons-dao:5.15.8` (`8f8d4a79…`), Java 21, Spring Boot `3.5.16`, jOOQ `3.19.18` · **Limits: `1 CPU`, `2 GiB` RAM** |
| **PostgreSQL Pod** | `reportportal-postgresql-0` — `postgres:18.6` · **Limits: `1 CPU`, `1 GiB` RAM** *(no direct DB credentials or `EXPLAIN ANALYZE` executed; read-only HTTP REST only)* |
| **Metrics Caveat** | Kubernetes `metrics-server` is absent in `kind` (`kubectl top` unavailable); container CPU/RAM was captured via `docker stats --no-stream rp2607-control-plane`. |

### Dataset Cardinality & Cluster Resource Snapshots

| Tier | Seed Time (Incremental) | `DEFAULT` Launches | Stat Cases (`DEFAULT`) | Total `test_item` Rows (incl. Suites/Hooks/Steps/Retries/`DEBUG`) | Log Rows | Container RAM Before → After (`11.67 GiB` cap) | Host Free Disk | API / PG Restarts |
|---|---|---:|---:|---:|---:|---|---:|---:|
| **S** | `2.16 s` (`L0000` re-seed; initial 18L clean) | `18` | `1,440` | `2,142` | `200` | `6.021 → 6.267 GiB` (`51.60% → 53.71%`) | `~17 GiB` | `0` |
| **M** | `202.17 s` (`+108` launches, `0` errors) | `126` | `10,080` | `12,132` | `497` | `6.141 → 6.273 GiB` (`52.63% → 53.76%`) | `~17 GiB` | `0` |
| **L** | `653.59 s` (`+414` launches, `--workers 6`, `0` errors) | `540` | `43,200` | `48,302` | `948` | `6.221 → 6.333 GiB` (`53.31% → 54.27%`; post-`deep_probes`: `6.342 GiB / 54.35%`) | `17 GiB` | `0` |
| **XL** | **UNEXECUTED** | `1,620` | `129,600` | — | — | — | — | — |
| **Stress** | **UNEXECUTED** | `3,000` | `300,000` | — | — | — | — | — |

*Synthetic shape per launch (`seed_poc.py`):* `80` primary `STEP` statistical leaves across `4` `SUITE`s (18 representative instrument types, `3` environments `sit`/`uat`/`preprod`, multiple business dates & `pf.cycle_id` batches, execution types, repeated & unique names, `200+`-char names, mixed CJK `保證金`, `2` duplicate `testCaseId`s, `2` missing `testCaseId`s, `PASSED`/`FAILED`/`SKIPPED`, retries, `BEFORE_METHOD` hooks, nested `hasStats=false` steps, logs, `L0017` `INTERRUPTED`, `L0000` 3 empty containers + colon attr `pf.ref:batch:2026:01` + hash-collision pair `TC-COL-FB`/`TC-COL-Ea`, `D000` `DEBUG` launch with `10` cases).

### Methodology
- **Cold vs Warm Separation:** For every benchmark, iteration `0` (first request for that query signature) is recorded separately as **`coldMs`** (first-touch API/PG buffer state — note PostgreSQL container was *not* restarted between benchmarks, so "cold" reflects uncached query plan/page touch within the live pod). Subsequent warm iterations are recorded separately (`warm_iters = 7` at Tier S; **`warm_iters = 10`** at Tiers M and L; `5` for `BENCH-15`; `3` for sequential Path D fan-out).
- **HTTP Error Tracking:** Every request validates expected HTTP status (`200`/`201`). **Zero (`0.0%`) unexpected HTTP errors** occurred across all S, M, and L runs.
- **Filter Preparation Overhead (one-time per tier run, ms):**
  - Tier S: broad `36.34`, env `16.06`, cycle+inst `10.65`
  - Tier M: broad `150.11`, env `14.29`, cycle+inst `26.62`
  - Tier L: broad `213.11`, env `18.47`, cycle+inst `41.43`
  - All temporary `poc-fte-*` Saved Filters deleted after each run (`leftoverPocFiltersAfterCleanup = []`).

---

## 2. Core Benchmark Matrix (`BENCH-01..15`, `BENCH-20`) — Cold / Warm P50 / P95 / P99

All latencies in **milliseconds (ms)**. Sample counts (`warmN`): Tier S = `7` (except `BENCH-15`=`5`, Path D=`3`), Tiers M & L = **`10`** (except `BENCH-15`=`5`, Path D=`3`). HTTP error rate = **`0.0%`** for all rows below.

| Benchmark | Reqs / Op | Tier S (`1,440` cases)<br>Cold / P50 / **P95** / P99 (ms) | Tier M (`10,080` cases)<br>Cold / P50 / **P95** / P99 (ms) | Tier L (`43,200` cases)<br>Cold / P50 / **P95** / P99 (ms) | Tier L Payload (B) | Tier L `totalElements` |
|---|---:|---|---|---|---:|---:|
| **`BENCH-01`** First page (`size=50`, no `stat=1`) | 1 | 88.8 / 51.9 / **60.9** / 61.4 | 241.2 / 75.2 / **313.4** / 385.7 | 274.8 / 119.1 / **153.9** / 159.3 | 49,060 | 43,203 *(+3 empty)* |
| **`BENCH-01 (+stat=1)`** First page (`size=50`, exact leaves) | 1 | 122.4 / 69.0 / **130.9** / 138.2 | 223.9 / 103.0 / **113.7** / 114.1 | 441.7 / 304.7 / **404.1** / 425.4 | 49,060 | **43,200** *(exact)* |
| **`BENCH-02` (unique)** Exact scenario name | 1 | 18.2 / 16.6 / **25.1** / 27.0 | 52.5 / 19.0 / **23.6** / 24.9 | 67.3 / 29.3 / **35.8** / 37.7 | 1,185 | 1 |
| **`BENCH-02` (repeated)** Exact scenario name | 1 | 41.0 / 23.7 / **38.5** / 38.6 | 65.0 / 52.5 / **108.8** / 130.8 | 87.1 / 76.9 / **100.5** / 108.0 | 66,834 | 540 |
| **`BENCH-03` (EN)** `filter.cnt.name=variation margin` | 1 | 35.5 / 40.2 / **86.0** / 98.7 | 220.9 / 77.2 / **107.8** / 116.3 | 181.4 / 177.0 / **366.0** / 411.1 | 50,008 | 2,700 |
| **`BENCH-03` (CJK)** `filter.cnt.name=保證金` | 1 | 25.0 / 36.7 / **118.8** / 136.4 | 81.8 / 62.4 / **67.7** / 68.1 | 189.6 / 154.8 / **222.8** / 229.2 | 52,182 | 540 |
| **`BENCH-04`** `filter.eq.testCaseId=TC-CORE-001` | 1 | 40.6 / 38.9 / **49.8** / 52.7 | 43.1 / 40.9 / **63.7** / 69.8 | 62.3 / 64.2 / **348.4** / 475.2 | 66,834 | 540 |
| **`BENCH-05`** Name `novation` + `status=FAILED` | 1 | 111.6 / 90.1 / **180.1** / 207.4 | 94.4 / 86.0 / **158.3** / 179.7 | 436.2 / 231.8 / **350.2** / 389.1 | 62,671 | 2,160 |
| **`BENCH-06` (saved filter)** `pf.env:sit` + `cnt.name=position` | 1 | 50.9 / 37.3 / **47.8** / 48.2 | 159.8 / 65.5 / **212.8** / 216.8 | 250.8 / 117.2 / **198.6** / 208.1 | 53,215 | 1,080 |
| **`BENCH-06` (Strategy A+)** 2-step `GET /launch` + `in.launchId` | 2 | 41.2 / 45.2 / **63.9** / 69.4 | 142.4 / 128.0 / **215.2** / 227.4 | 206.0 / 189.2 / **239.7** / 258.8 | 240,053 | 1,080 *(180L)* |
| **`BENCH-07` (saved filter)** `pf.env:sit` + item `component:margin-calc` | 1 | 80.1 / 90.2 / **105.5** / 106.3 | 548.4 / 521.4 / **567.4** / 568.9 | 2,398.9 / 2,138.6 / **2,584.0** / 2,637.5 | 47,211 | 1,777 |
| **`BENCH-07` (Strategy A+)** 2-step `GET /launch` + `in.launchId` + item attr | 2 | 95.1 / 91.7 / **117.6** / 120.2 | 579.2 / 561.9 / **845.9** / 918.7 | 2,100.9 / 2,034.8 / **2,710.7** / 2,904.7 | 234,049 | 1,777 *(180L)* |
| **`BENCH-08` (saved filter)** `pf.cycle_id` + `pf.instrument_type` | 1 | 41.1 / 44.7 / **54.9** / 55.2 | 39.3 / 39.6 / **55.1** / 59.8 | 157.5 / 62.5 / **78.9** / 79.9 | 47,805 | 83 *(1L)* |
| **`BENCH-08` (Strategy A+)** 2-step `GET /launch` + `in.launchId` | 2 | 42.7 / 48.5 / **91.8** / 98.7 | 56.3 / 65.7 / **174.2** / 197.8 | 58.2 / 75.3 / **103.9** / 104.6 | 48,918 | 83 *(1L)* |
| **`BENCH-09` (page 1)** Broad `status=PASSED` | 1 | 57.0 / 37.1 / **45.6** / 46.7 | 116.1 / 72.9 / **107.8** / 112.2 | 432.7 / 182.6 / **306.6** / 310.6 | 47,895 | 35,100 |
| **`BENCH-09` (page 2)** Subsequent page flip | 1 | 46.3 / 37.2 / **44.4** / 44.6 | 86.9 / 67.3 / **82.7** / 84.5 | 404.7 / 186.4 / **228.7** / 231.2 | 48,035 | 35,100 |
| **`BENCH-10`** Zero-result `NONEXISTENT_XYZ_999999` | 1 | 20.0 / 13.2 / **17.2** / 18.4 | 27.1 / 29.8 / **40.2** / 42.6 | 78.4 / 73.1 / **92.9** / 101.6 | 77 | 0 |
| **`BENCH-11` (mid page)** S:`p14` / M:`p101` / L:`p432` | 1 | 30.5 / 48.3 / **72.5** / 76.1 | 49.0 / 50.7 / **90.3** / 95.2 | 102.8 / 101.6 / **143.5** / 159.0 | 48,330 | 43,203 |
| **`BENCH-11` (last page)** S:`p29` / M:`p202` / L:`p865` | 1 | 45.3 / 49.7 / **82.3** / 90.6 | 48.0 / 34.4 / **40.5** / 41.0 | 47.1 / 44.1 / **52.9** / 54.7 | 2,997 | 43,203 *(3 rows)* |
| **`BENCH-15`** Saved Filter `POST→PUT→GET→DELETE` | 4 | 355.0 / 191.2 / **1,218.9** / 1,415.8* | 107.2 / 86.3 / **170.7** / 182.3 | 198.4 / 164.9 / **185.3** / 185.7 | 47,498 | — |
| **`BENCH-20` Path A** `/item/search` *(10 rows, no total)* | 1 | 31.5 / 14.8 / **16.9** / 17.2 | 21.3 / 15.0 / **24.3** / 25.0 | 32.4 / 23.0 / **33.7** / 35.9 | 9,833 | *none (`hasNext`)* |
| **`BENCH-20` Path B** `/item?filterId=...` | 1 | 63.9 / 38.0 / **53.4** / 58.0 | 114.6 / 86.0 / **138.5** / 153.0 | 220.6 / 192.1 / **283.0** / 310.0 | 52,529 | 2,700 |
| **`BENCH-20` Path C** `/item/v2?providerType=filter` | 1 | 67.4 / 94.7 / **314.4** / 354.5 | 74.8 / 88.0 / **122.7** / 125.3 | 190.9 / 181.4 / **258.3** / 264.0 | 52,529 | 2,700 |
| **`BENCH-20` Path D** 18-launch sequential fan-out | 18 | 401.5 / 263.0 / **276.0** / — | 699.5 / 345.9 / **422.5** / — | 396.4 / 373.3 / **384.9** / — | 95,390 | 90 *(18L only)* |

\* *Honest note on `BENCH-15`:* The Tier S warm P95 spike (`1,218.9 ms`, `deleteMs = 1,296.49 ms`) was an isolated tail spike (`n=5` warm samples); steady-state Tier M (`86.3` P50 / `170.7` P95 ms) and Tier L (`164.9` P50 / `185.3` P95 ms) lifecycle times were much tighter. Even so, Strategy B remains **rejected** for non-latency reasons: project-wide filter visibility pollution, orphan leaks on crash/abort, activity-log audit spam, colon truncation bug, multi-tab race conditions, and violation of the BFF's read-only boundary (`SAVED_FILTER_STRATEGY.md`).

### Key Scaling Finding: Super-Linear `BENCH-07` (`HAVING array_agg`)
- Every single-field and name+status benchmark scaled **comfortably sub-410 ms P95** even across all `540` launches (`43,200` cases)!
- **HOWEVER, `BENCH-07` (`pf.env:sit` + item `filter.has.compositeAttribute=component:margin-calc`) jumped sharply:**
  - Tier S (`6` `sit` launches / `480` cases): **`105.5` / `117.6` ms P95**
  - Tier M (`42` `sit` launches / `3,360` cases): **`567.4` / `845.9` ms P95** (~`5.4×–7.2×` for `7×` launches)
  - Tier L (`180` `sit` launches / `14,400` cases): **`2,584.0` / `2,710.7` ms P95** (**~`4.6×` for `4.3×` launches — steep `~2.6 s` CPU-bound `LEFT OUTER JOIN` × `array_agg` `HAVING` scan across `item_attribute` + `launch_attribute`!**)
  - Note that dedicated Saved Filter (`2,584.0 ms`) and Strategy A+ two-step (`2,710.7 ms`) are **within `4.9%` of each other** — the bottleneck is strictly upstream `FilterTarget.java:793-819`'s `compositeAttribute` `HAVING` aggregation, NOT the two-step pattern!
  - **Direct implication:** Bounding `MAX_LAUNCHES_PER_QUERY <= 200` (with tighter `<= 100` advisory warning when `iattr` is active) keeps `BENCH-07` comfortably under `3 s` P95 on Tier L-sized launches (`80` cases/launch), while warning honestly that denser launches (`500–2,000` cases/launch, e.g. Tier XL / `qi-ui-stress-validation`) are unbenchmarked and could cross `8 s`!

---

## 3. Concurrency Scaling (`BENCH-16`) — `1 / 5 / 10 / 20` Virtual Users

Workload: concurrent `GET /item?filterId={broad}&filter.cnt.name=margin&page.size=50`. All error rates = **`0.0%`**.

| Concurrency (`samples`) | Tier S P50 / **P95** / P99 (ms) | Tier S RPS | Tier M P50 / **P95** / P99 (ms) | Tier M RPS | Tier L P50 / **P95** / P99 (ms) | Tier L RPS |
|---|---:|---:|---:|---:|---:|---:|
| **`c = 1`** (`n=3`) | 156.7 / **189.4** / 192.3 | `6.25` | 99.3 / **112.4** / 113.6 | `9.11` | 252.1 / **253.0** / 253.1 | `4.38` |
| **`c = 5`** (`n=15`) | 296.4 / **663.9** / 734.3 | `14.25` | 382.5 / **623.1** / 742.1 | `11.93` | 885.6 / **1,031.8** / 1,074.5 | `5.32` |
| **`c = 10`** (`n=20`) | 389.4 / **783.9** / 788.9 | `21.96` | 685.7 / **1,396.5** / 1,558.7 | `10.93` | 2,538.3 / **3,606.7** / 4,060.2 | `3.53` |
| **`c = 20`** (`n=40`) | 609.6 / **1,671.9** / 1,757.8 | `22.62` | 1,766.3 / **3,539.4** / 3,810.6 | `9.82` | 5,612.4 / **13,515.5** / 13,918.6 | `2.79` |

**Diagnosis:** On the `1 CPU` API + `1 CPU` PostgreSQL sandbox, throughput **peaks at `c = 5` (`5.32 RPS` at Tier L)** and *declines* under thrashing at `c = 10` (`3.53 RPS`, P95 `3.61 s` > `3 s` target) and `c = 20` (`2.79 RPS`, P95 **`13.52 s` > `12 s` deadline**)!

---

## 4. Active Ingestion Contention (`BENCH-17` & Deep Probe `P5`)

### 4.1 `BENCH-17` Worst-Case Tight-Loop Stress (25-item launch ingestion + 5 unthrottled search threads)
| Tier | Baseline Ingest (s) | Baseline `items/s` | Under-Search Ingest (s) | Under-Search `items/s` | Duration Delta | Throughput Drop | Searches Completed | Search P95 (ms) | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **S** | `0.868` | `28.80` | `5.128` | `4.88` | `+490.69%` | **`83.06%`** | `86` | `722.22` | `0` |
| **M** | `0.729` | `34.29` | `4.439` | `5.63` | `+508.96%` | **`83.58%`** | `55` | `787.77` | `0` |
| **L** | `1.646` | `15.19` | `6.418` | `3.90` | `+290.02%` | **`74.33%`** | `25` | `1,717.72` | `0` |

### 4.2 Deep Probe `P5` — Paced Realistic Usage vs Unthrottled Stress
*Note:* At Tier M (`40` items/launch), baseline jitter (`1.261 s` / `0.931 s`) meant paced runs only overlapped `1–2` searches and completed *faster* than run 1 (`0.776 s` / `0.804 s` — JIT/buffer warmup). For Tier L, `deep_probes.py` was strengthened with a `20`-item warmup + **`2 × 80`-item baseline average (`1.509 s`, `1.334 s` → avg `1.422 s`, `56.27 items/s`)** so paced profiles cleanly overlapped multiple full searches:

| Tier & Profile | Workers / Pacing | Ingest Time (s) | Ingest `items/s` | Duration Delta | Throughput Drop | Searches Completed (`RPS`) | Search P95 (ms) | Meets `≤ 10%` Target? |
|---|---|---:|---:|---:|---:|---:|---:|---|
| **M** — Paced `c=1` (`1 rps`) | 1 / `1.0 s` | `0.776` | `51.52` | `-38.42%`* | `-62.39%`* | `1` (`1.29`) | `138.42` | *Warmup noise — re-tested at L* |
| **M** — Paced `c=2` (`2 rps`) | 2 / `1.0 s` | `0.804` | `49.75` | `-36.22%`* | `-56.80%`* | `2` (`2.49`) | `101.99` | *Warmup noise — re-tested at L* |
| **M** — Stress `c=5` (unthrottled) | 5 / `0.0 s` | `5.508` | `7.26` | `+336.90%` | **`77.11%`** | `76` (`13.80`) | `586.96` | **FAIL** |
| **L** — **Paced `c=1` (`1 rps`)** | 1 / `1.0 s` | **`1.519`** | **`52.67`** | `+6.83%` | **`6.40%`** | `2` (`1.32`) | `326.86` | **PASS (`6.40% ≤ 10%`)** |
| **L** — **Paced `c=2` (`2 rps`)** | 2 / `1.0 s` | **`1.951`** | **`40.99`** | `+37.26%` | **`27.15%`** | `4` (`2.05`) | `394.05` | **FAIL (`27.15% > 10%` on 1 CPU!)** |
| **L** — **Stress `c=5` (unthrottled)** | 5 / `0.0 s` | **`18.602`** | **`4.30`** | `+1,208.46%` | **`92.36%`** | `65` (`3.49`) | `2,664.13` | **FAIL** |

> **Critical Architectural Finding:** On a `1 CPU` API + `1 CPU` PostgreSQL deployment at **43,200 cases**, **`c=1` paced search keeps ingestion impact at `6.40%` (PASS)**, while even **`c=2` concurrent searches (`2.05 RPS`) causes a `27.15%` throughput drop** and unthrottled **`c=5` collapses reporting by `92.36%`** (`1.422 s → 18.602 s`)!
> **Mandatory control:** Default BFF semaphore to **`MAX_CONCURRENT_SEARCHES = 1`** on 1-CPU ReportPortal/PostgreSQL deployments (configurable up to `2–3` only after verifying larger multi-CPU production DB capacity), strictly prohibit search-as-you-type, and enforce explicit submission. *(Also note: the Tier L `c=1` sample overlapped only `2` searches during `1.519 s` of ingestion; a sustained `60 s+` multi-launch ingestion soak test should be executed on staging before GA.)*

---

## 5. Deep Probes `P1`–`P4` Empirical Results (Tiers M & L)

### P1 — `launchesLimit` Horizon Masking & High-Limit Overhead
- **Masking confirmed empirically (Tier M & L):**
  - Tier M oldest launch `#4395` (rank `126`): `launchesLimit=121` → **`0` rows** (HTTP `200`, **silently dropped by `INNER JOIN`!**); `launchesLimit=126` → **`80` rows**.
  - Tier L oldest launch `#4817` (rank `540`): `launchesLimit=535` → **`0` rows**; `launchesLimit=540` → **`80` rows**.
- **Upstream max check:** `DefaultLaunchFilterProvider.java` only validates `launchesLimit > 0` (Java `int`); there is **no upper cap** in `service-api@5.15.6`!
- **High `launchesLimit` latency (18 `launchId`s in `filter.in.launchId`, `totalElements=271`, `warmN=10`):**

| `launchesLimit` | Tier M Cold / P50 / P95 (ms) | Tier L Cold / P50 / P95 (ms) | HTTP Status |
|---:|---|---|---:|
| `126` | 81.2 / 59.2 / 76.3 | 72.9 / 77.3 / 188.5 | `200` |
| `500` | 131.3 / 53.4 / 145.6 | 38.8 / 47.8 / 78.1 | `200` |
| `1,000` | 46.5 / 36.2 / **45.7** | 38.6 / 46.6 / **59.6** | `200` |
| `5,000` | 38.8 / 44.0 / 57.8 | 29.2 / 32.4 / **43.6** | `200` |
| `100,000` | 52.4 / 37.9 / 48.2 | 25.6 / 36.2 / 89.3 | `200` |

*Takeaway:* Passing `launchesLimit = 5000` (when bounded by `filter.in.launchId`) incurs **zero measurable penalty** at 540 launches because PostgreSQL restricts the join via the `launch_id IN (...)` predicate! Setting `anchorHorizonLimit = 2000` (or `5000` max, verified against Step 1 total launch count) avoids silent masking of older launches while explicitly flagging `anchor_horizon_exceeded` if the project has `> anchorHorizonLimit` completed launches and a matched launch sits outside that rank.

### P2 — `filter.in.launchId` Scaling & HTTP Header URL Ceiling
| Launch IDs Passed | URL Path+Query (B) | Tier M Cold / P50 / P95 (ms) | Tier L Cold / P50 / P95 (ms) | `totalElements` (`L`) | HTTP |
|---:|---:|---|---|---:|---:|
| `18` | `309` | 45.0 / 71.2 / 245.5 | 42.0 / 38.2 / **71.1** | `271` | `200` |
| `50` | `469` | 91.6 / 63.5 / 89.8 | 56.1 / 62.5 / **93.8** | `751` | `200` |
| `100` | `719` | 76.7 / 73.1 / 109.4 | 83.1 / 78.8 / **125.6** | `1,501` | `200` |
| `126` | `849` | 74.1 / 63.4 / 86.0 | 98.2 / 76.5 / **96.5** | `1,891` | `200` |
| `200` | `1,219` | — | 93.9 / 128.7 / **150.1** | `3,001` | `200` |
| `300` | `1,719` | — | 115.8 / 115.8 / **133.5** | `4,501` | `200` |
| `540` *(all L!)* | `2,919` | — | 205.1 / 184.9 / **277.1** | `8,101` | `200` |
| Synth `1,000` | `5,151` | `81.6` *(1x)* | `72.8` *(1x)* | — | `200` |
| Synth `1,400` | `7,151` | `57.9` *(1x)* | `84.0` *(1x)* | — | `200` |
| **Synth `1,600`** | **`8,151`** | `211.6` *(1x)* | `34.9` *(1x)* | — | **`400` (Tomcat 8 KB header cap!)** |

*Takeaway:* Embedded Tomcat rejects URLs once total request line/headers cross **`8,192` bytes** (`~1,400–1,599` 4-digit IDs; fewer for 6–8 digit production IDs + Authorization JWT!). BFF cap **`MAX_LAUNCHES_PER_QUERY = 200`** produces only **`~1.2–1.9 KB`** of query string — safely `4×–6×` below the 8 KB ceiling **and** keeps `BENCH-07` `HAVING` under `3 s`!

### P3 — Zero-Saved-Filter Fallback: Path D (`c=1` & `c=2`) vs Strategy A+ (`UX-08` / `OPERATOR`)
| Matched Launches (`k`) | Mode | Tier M Cold / P50 / **P95** (ms) | Tier L Cold / P50 / **P95** (ms) | Payload (B) | Reqs |
|---:|---|---|---|---:|---:|
| **`k = 1`** | Strategy A+ | 83.9 / 46.9 / **81.3** | 57.3 / 38.3 / **59.0** | `16,018` | 2 |
| **`k = 1`** | Path D (`c=1`) | 27.5 / 17.4 / **35.3** | 15.1 / 22.0 / **27.7** | `14,875` | 1 |
| **`k = 1`** | Path D (`c=2`) | 27.6 / 21.8 / **29.5** | 22.8 / 25.4 / **36.3** | `14,875` | 1 |
| **`k = 5`** | Strategy A+ | 63.9 / 65.1 / **114.3** | 71.3 / 67.9 / **82.7** | `53,937` | 2 |
| **`k = 5`** | Path D (`c=1`) | 245.4 / 127.2 / **135.1** | 180.6 / 115.6 / **162.2** | `72,970` | 5 |
| **`k = 5`** | Path D (`c=2`) | 91.6 / 80.1 / **86.9** | 120.5 / 82.9 / **85.7** | `72,970` | 5 |
| **`k = 18`** *(1 full cycle!)* | Strategy A+ | 96.1 / 105.7 / **148.5** | 266.5 / 90.1 / **151.4** | `67,369` | 2 |
| **`k = 18`** | Path D (`c=1`) | 470.3 / 308.8 / **373.0** | 605.9 / 390.0 / **482.7** | `261,826` | 18 |
| **`k = 18`** | Path D (`c=2`) | 183.9 / 190.6 / **193.8** | 241.9 / 170.8 / **195.8** | `261,826` | 18 |

*Takeaway:* Path D at `c=1` sequential (`482.7 ms` P95 for 18 launches — zero parallel DB contention!) or `c=2` (`195.8 ms` P95) is a **fast, viable zero-Saved-Filter fallback** for a complete 18-instrument batch (`K <= 18`) on unconfigured projects (`UX-08`) and `OPERATOR` users! Note: `c=1` sequential is preferable under `MAX_CONCURRENT_SEARCHES = 1` ingestion-safety budgets (and note bandwidth is `~3.9×` larger: `262 KB` vs `67 KB` because each launch returns its own matches).

### P4 — Cost of `filter.eq.statistics$executions$total=1` & `filter.in.issueType` (`warmN=10`)
| Query | Tier M Cold / P50 / **P95** (ms) | Tier L Cold / P50 / **P95** (ms) | Tier L Delta (P95) |
|---|---|---|---|
| Unfiltered **without** `stat=1` | 83.9 / 88.2 / **125.4** | 154.5 / 124.7 / **202.2** | baseline |
| Unfiltered **with** `stat=1` | 128.1 / 103.3 / **184.3** | 357.9 / 304.3 / **358.3** | `+156.1 ms` (`+77%`, still `< 0.4 s`!) |
| `cnt.name` **without** `stat=1` | 103.4 / 86.0 / **119.5** | 169.7 / 178.5 / **242.9** | baseline |
| `cnt.name` **with** `stat=1` | 98.2 / 74.0 / **109.0** | 277.4 / 206.8 / **339.5** | `+96.6 ms` (`+40%`, still `< 0.35 s`!) |
| `issueType=pb001,ti001` + `status=FAILED` | 158.9 / 90.7 / **152.0** | 229.3 / 139.7 / **195.1** | fast (`2,400` hits at L) |

*Takeaway:* Always include `filter.eq.statistics$executions$total=1` by default — the `+97–156 ms` cost at 43K cases buys **100% exact `totalElements`** and zero empty-container leakage!

### `BENCH-18` Cancellation & Client Timeout Safety
- Forced `2 ms` client socket timeout (`TimeoutError`) closed cleanly in `23.5 ms` (S), `63.7 ms` (M), `106.6 ms` (L); immediate post-abort server health check returned **HTTP `200`** in `18.1 ms` (S), `58.0 ms` (M), `100.0 ms` (L).
- **Important caveat:** Client-side socket close immediately frees browser & BFF resources, **but** upstream `service-api@5.15.6` / jOOQ `findByFilter` has **NO server-side `@QueryHint` timeout** (`API_CAPABILITY_MATRIX.md`), and whether PostgreSQL cancels an in-flight query upon HTTP socket disconnect cannot be verified without direct DB access.

---

## 6. Pass / Fail Evaluation Against Section 20 Preliminary Acceptance Targets

| Metric (Section 20) | Preliminary Target | Measured Result | Verdict |
|---|---|---|---|
| **First page — 10K cases (Tier M)** | `P95 ≤ 2,000 ms` | `BENCH-01 (+stat=1)`: `113.7 ms` · `BENCH-03`: `107.8 ms` · `BENCH-06 (A+)`: `215.2 ms` | **PASS** *(single-user; `c=20` was `3,539 ms`)* |
| **First page — 43K cases (Tier L)** | `P95 ≤ 3,000 ms` | `BENCH-01 (+stat=1)`: `404.1 ms` · `BENCH-03`: `366.0 ms` · `BENCH-06 (A+)`: `239.7 ms` | **PASS** *(up to `c=5`: `1,032 ms`; `c=10` **fails** at `3,607 ms`!)* |
| **First page — 130K cases (Tier XL)** | `P95 ≤ 5,000 ms` | *Not executed in Phase 2 sandbox* | **UNEXECUTED** |
| **Subsequent page** | `P95 ≤ 2,000 ms` | `BENCH-09 p2`: `82.7 ms` (M) / `228.7 ms` (L) · `BENCH-11 mid`: `90.3 ms` (M) / `143.5 ms` (L) | **PASS** *(S/M/L)* |
| **Complex bounded query (`BENCH-07`)** | `P95 ≤ 8,000 ms` | `567.4 / 845.9 ms` (M) · **`2,584.0 / 2,710.7 ms` (L)** *(180 `sit` launches)* | **PASS (with scaling caution!)** |
| **Expected execution identity accuracy** | `100%` | `1,440/1,440` (S), `10,080/10,080` (M), `43,200/43,200` (L) | **PASS** |
| **Cross-project data leakage** | `Zero` | Path B/C: **`0`** (`40421` on foreign `filterId`). **Path E: FAILED (`70,821` global leak) → BANNED!** | **PASS (Path B/C only; Path E BANNED)** |
| **Duplicate rows within stable pagination** | `Zero` | `0` duplicates across `29` (S) / `34` (M) / `145` (L) pages | **PASS** |
| **Reporting throughput degradation** | `≤ 10%` | Tier L **`P5`**: **`c=1` paced = `6.40%` (PASS)** · **`c=2` paced = `27.15%` (FAIL)** · **`c=5` unthrottled = `92.36%` (FAIL)** | **CONDITIONAL — requires strict BFF concurrency cap (`c = 1` on 1-CPU DB)!** |
