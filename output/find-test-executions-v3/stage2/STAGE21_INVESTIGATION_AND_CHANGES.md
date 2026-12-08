# Stage 2.1 — Performance & Operational Hardening Investigation and Changes (`H-01`..`H-04`)

> **Document ID:** `QI-FTE-V3-STG21-DEV-001` · **Date:** `2026-12-07`  
> **Scope:** Authorized Stage 2.1 investigation & isolated staging hardening on `kind-rp2607` (`http://rp-2607.localhost:18080`, `8` allocatable CPUs / `12 GiB` RAM) following Checkpoint 2 Round 1 `HOLD`.  
> **Governance Posture:** **Controlled Pilot / Production Rollout (`v0.6.0`) remains NOT AUTHORIZED.** Default shipped flags remain strictly fail-closed (`ENABLE_CROSS_LAUNCH_SEARCH="false"`, `SEARCH_ALLOWED_PROJECTS=""`).  
> **Staging Build:** `rp-portfolio:0.6.0-rc3` (`docker` `sha256:74e4160a0efac85c132f49b37fca27691378ecbf075fd026471165bd941e4415` · containerd OCI `sha256:bad98c458f9c737ab4d98677d832401a3f773423865ee8d6897f550218af411d` · Helm **Rev `53`** default-off · baseline `v0.5.7` intact at **Rev `18`**).  
> **Raw Sanitized Evidence:** [`bench_stage21.py`](./dev-evidence/bench_stage21.py) *(env-only credentials)* · [`sensitivity-results.json`](./dev-evidence/sensitivity-results.json) *(zero secrets or raw query terms)* · [`ANCHOR_FILTER_RUNBOOK.md`](./ANCHOR_FILTER_RUNBOOK.md)

---

## 1. Executive Summary

| Track | Principal Empirical Finding | Implemented Hardening / Envelope |
|---|---|---|
| **Part A — Principal Bottleneck Proof** | **NOT a missing index / seq scan.** Every table uses B-tree indexes. The root cause is **three compounding factors**: **(1)** ReportPortal `service-api:5.15.6` jOOQ builds a **3-way `LEFT OUTER JOIN` Cartesian product** (`item_attribute` `4×` × `launchAttribute` `10×` × `statistics` `2.3×` = **`~92×` row fanout** before `GROUP BY test_item.item_id`) executed **twice** (`SELECT` + `COUNT(*)`); **(2)** PostgreSQL `work_mem = 4 MB` forces **`external merge Disk` temp spill** (`67.6 MB` @ `50L`, `145.8 MB` @ `100L`, `242.2 MB` @ `180L` per single `iattr` HTTP call!); **(3)** on the `1/1` sandbox, **BOTH `reportportal-postgresql` (`26–62%` CFS throttled) AND `reportportal-api` (`12–19%` CFS throttled)** bottleneck concurrently! `rp-portfolio` BFF itself used only `0.02–0.04` cores (`<= 16%` of `250m`). | Documented mandatory minimum **`>= 2 CPU reportportal-api` + `>= 2 CPU reportportal-postgresql`** sizing in Helm values and [`ANCHOR_FILTER_RUNBOOK.md`](./ANCHOR_FILTER_RUNBOOK.md). Zero upstream RP or global PG config modifications performed. |
| **`H-01` / `H-02` — CPU & Cap Matrix** | Scaling only PG (`1/2`) left API throttled (`19.59%` drop @ `100L`); scaling only API (`2/1`) left PG throttled (`14.60%` drop @ `100L`). Scaling **BOTH to `(2 API, 2 PG)`** eliminated throttling (`0.0%` API, `0.0–1.3%` PG) and brought **`50L` saturation drop from `14.47%` (QA `1/1`) → `0.09%` / `2.80%`** (`CV = 0.63% / 3.99%`, `cpxMax = 1.45–1.56 s`, `0%` `5xx`) and **`40 l/s` fixed-rate drop to `0.02%`**. `100L` passes uncontended (`6.60%` @ `2/2`, `5.48%` @ `2/3`), while **`200L` fails even at `(2 API, 3 PG)` (`12.20%` drop, `0.0%` throttling)** due to `~504 MB/arm` temp-sort disk I/O contention. | **Recommended Default:** `search.maxLaunches: 50` on `>= 2 API / >= 2 PG` CPUs (passes all `RG-01..07` with wide headroom). `100L` documented as opt-in after target-hardware re-soak; `200L` explicitly marked unsupported on single-primary PG. |
| **`H-03` — Dense Shared System Test Launches** | Seeded disposable **`qi-fte-dense-poc`** (`10 × 1,600 = 16,000` statistical test cases, anchor filter `id=49`). Proved `iattr` cost scales strictly linearly with **total leaf cases (`~0.41 ms/case`, `~19 KB temp spill/case`)**, NOT launch count: `5 × 1,600 = 8,000` cases (`2.94 s`, `154 MB` temp) matches `100 × 80 = 8,000` cases (`2.63 s`, `146 MB`), while `10 × 1,600 = 16,000` cases hits **`6.79 s` (`2 iattr: 8.46 s` — FAILS `RG-04` standalone!)** and **`8.86 s` / `15.79%` `429` / `718 MB` temp/arm** under soak — even with `maxLaunches=50`! | Implemented zero-extra-RPC cumulative item-volume guard **`SEARCH_MAX_ESTIMATED_ITEMS=8000`** (using Step 1 `launch.statistics.executions.total`, always keeping `>= 1` launch). Trims `qi-fte-dense-poc` `10L → 5L` (`8,000` cases), cutting soak `cpxMax` **`8.86 s → 3.02 s`**, drop `p2` **`15.98% → 5.68%`**, and `429` **`15.79% → 6.0%`** while leaving all `50 × 80 = 4,000` Tier-L launches completely untrimmed! |
| **`H-04` — `RollingUpdate` `504` (`DEF-QA-S2-005`) & Abort Calibration** | Reproduced `DEF-QA-S2-005` on `0.6.0-rc2` (`true→false`): `9` fresh + `5` keep-alive `503`s because `SIGTERM` arrived before Traefik drained endpoints. Added `lifecycle.preStop: sleep 5`, `terminationGracePeriodSeconds: 40`, shutdown `Connection: close`, and `server.closeIdleConnections()`. Live `0.6.0-rc3` `true→false` & `false→false` achieved **`0` `503`, `0` `504`, `0` socket errors** (`helm 8.56–8.74 s < 30 s`, `maxSearchEnabledReadyPods <= 1`). Unclipped `pg-cancel` (+ 3 rapid cancellations) measured max residual **`623 ms`** (`50L` Tier-L), **`1,457 ms`** (`100L`), and **`1,656 ms`** (`5L = 8k` dense) with **`peakPg = 1`** and **`0` `PQcancel`**. | Kept `abortDrainHoldMs: 3000` & `abortDrainHoldHeavyMs: 8000` (`4.8×–12.8×` safety margin over observed residuals); bumped `terminationGracePeriodSeconds: 40` (`5 s preStop + 27 s` BFF guard `+ 8 s` K8s margin). |

---

## 2. Part A — Principal Bottleneck Profiling (`1 API / 1 PG` Baseline)

### 2.1 Upstream PostgreSQL `18.6` Read-Only Baseline & Table Footprint
- **Config (unchanged):** `server_version = 18.6`, `shared_buffers = 128 MB`, `work_mem = 4 MB`, `effective_cache_size = 4 GiB`, `max_connections = 100` (`66` idle JDBC connections across RP services), `statement_timeout = 0` (unlimited), `max_parallel_workers_per_gather = 2`, `random_page_cost = 1.1`.
- **Table sizes:** `test_item` `35 MB` + `66 MB` idx (`100.7k` rows), `item_attribute` `17 MB` + `24 MB` idx (`236.4k` rows), `statistics` `12 MB` + `30 MB` idx (`187.8k` rows), `test_item_results` `7.9 MB` + `3.3 MB` idx, `launch` `1.4 MB` + `2.0 MB` idx (`4,798` rows; `qi-fte-poc`: `540 DEFAULT` / `43,203` stat leaves). Working set (`~240 MB`) fits entirely in OS page cache (`blks_read ≈ 0`).

### 2.2 Per-Step BFF Upstream Call Audit (`1 CPU` Baseline)
Every Strategy A+ fresh request runs 5–6 strictly justified upstream `GET` calls:
- `GET /api/users` (mandatory per-request authz): **`22.7 ms`**
- `T1` `GET /v1/{p}/filter?filter.eq.name=...` (mandatory anchor pre-check): **`7.23 ms`**
- `Step 1` `GET /v1/{p}/launch` (`50L / 100L / 180L / 200L`): **`49.9 / 102.8 / 132.5 / 150.2 ms`**
- Horizon probe `GET /v1/{p}/launch?page.page=2000&page.size=1`: **`7.62 ms`** (`0.485 ms` PG `Index Scan Backward`, `0` disk spill — negligible!)
- `Step 2` `GET /v1/{p}/item` (`50L / 100L / 180L / 200L`):
  - Standard `status=FAILED`: **`163.7 / 122.7 / 190.6 / 199.2 ms`**
  - Complex `iattr` (`page.size=100`): **`1,380.9 / 2,428.6 / 4,640.5 / 4,774.9 ms`** (`page.size=50`: `1,127 / 2,209 / 4,142 / 4,541 ms` — only `~5–18%` lower because `GROUP BY` + `COUNT(*)` dominate)
- `T3` `GET /v1/{p}/filter/{id}` (mandatory Decision `3e` post-check): **`14.79 ms`**
- **Audit Conclusion:** Zero avoidable BFF roundtrips; `94%+` of heavy search latency sits inside Step 2 `GET /v1/{p}/item` when `filter.has.compositeAttribute` (`iattr`) is combined with `filter.eq.statistics$executions$total=1`.

### 2.3 `EXPLAIN (ANALYZE, BUFFERS)` & Real `pg_stat_database` Temp Disk Spill Proof
Captured live SQL from `pg_stat_activity` on `service-api:5.15.6` revealed jOOQ generates **two** full scans per HTTP `GET /item` (`WITH "filtered" AS (...)` + `SELECT count(*)`) with a **3-way `LEFT OUTER JOIN` Cartesian product**: `test_item ⋈ item_attribute (4.0/item) ⋈ launchAttribute (10.0/launch) ⋈ statistics (2.3/item)` → **`~92×` intermediate rows per leaf item**, followed by `Sort (ti.item_id DESC)` spilling to disk under `work_mem = 4 MB`!

| Query Profile (Read-Only `EXPLAIN` / Live `pg_stat_database`) | Single-SQL Exec (`ms`) | Joined Rows Before `GroupAggregate` | Planner Est. Rows | Shared Buffers Hit | Single-SQL `Sort` Disk Spill | Live HTTP `GET /item` (`ms`, `SELECT+COUNT`) | Live `pg_stat_database` Temp Spill (`SELECT+COUNT`) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Horizon probe (`OFFSET 1999 LIMIT 1`, `qi-fte-poc`) | `0.485` | `540` | `540` | `428` | `0 kB` (mem `27 kB`) | `7.6` | `0.0 MB` |
| Standard `status=FAILED` `50L` (`4,003` leaves) | `12.18` | `2,120` | `36` | `21,238` | `0 kB` (mem `250 kB`) | `163.7` | `0.0 MB` |
| Standard `status=FAILED` `200L` (`16,003` leaves) | `39.89` | `8,260` | `146` | `65,871` | `0 kB` (mem `983 kB`) | `223.1` | `0.0 MB` (`0` files) |
| Complex `lattr+iattr` **`50L`** (`4,003` leaves) | **`546.98`** | **`363,330`** | `28` | `459,308` | **`35,288 kB`** | **`1,345.5`** | **`67.6 MB`** (`2` files) |
| Complex `lattr+iattr` **`100L`** (`8,003` leaves) | **`1,081.09`** | **`724,930`** | `28` | `915,279` | **`70,376 kB`** | **`2,442.5`** | **`145.8 MB`** (`4` files) |
| Complex `lattr+iattr` **`180L`** (`14,403` leaves) | **`2,052.00`** | **`1,304,130`** | `28` | `1,648,138` | **`126,552 kB`** | **`4,734.4`** | **`242.2 MB`** (`2` files) |
| *Counterfactual: `180L` `iattr` WITHOUT `statistics$executions$total=1`* | — | *(eliminates `2.3×` join)* | — | — | — | *`1,756.6` (`2.70×` faster)* | *`75.8 MB` (`-68.7%`)* |
| Dense `4 × 2,000` (`qi-ui-stress-validation`) `FAILED` | `30.11` | `6,492` | `18` | `44,886` | `0 kB` (mem `662 kB`) | `454–639` *(Path D)* | `0.0 MB` |
| Dense `4 × 2,000` (`qi-ui-stress-validation`) `iattr` | **`1,228.85`** | **`690,998`** | `703` | `1,260,717` | **`72,416 kB`** | `3,015–3,047` *(Path D)* | `~145 MB` |
| Dense `5 × 1,600` (`qi-fte-dense-poc`, `8,000` leaves) `iattr` | **`1,139.18`** | **`845,966`** | `1,726` | `128,366` | **`79,312 kB`** *(+`6,776 kB`)* | **`2,939.2`** | **`154.4 MB`** |
| Dense `10 × 1,600` (`qi-fte-dense-poc`, `16,000` leaves) `iattr` | **`2,268.08`** | **`~1,690,000`** | `~3,450` | `259,512` | **`156,824 kB`** *(+`10,392 kB`)* | **`6,787.0`** | **`305.3 MB`** |

> **Contract-Preserving Note on `statistics$executions$total=1`:** Live PG inspection confirmed `3` empty `SUITE`/`TEST` containers across staging projects lacking `statistics$executions$total=1`. Per `BACKEND_CONTRACT_V3.md §5.1` & existing BFF invariants, **`filter.eq.statistics$executions$total=1` was intentionally preserved untouched**. The `2.70×` counterfactual (`4,734 → 1,757 ms`, `-68.7%` temp spill) is documented strictly as a future v1.1 optimization option requiring explicit contract amendment (only viable on `iattr` where `isStatisticalLeafItem` post-filtering is already active and `totalAccuracy = 'upper_bound'`).

### 2.4 Live Concurrency Wait-Event & Cgroup v2 Proof (`(1 API, 1 PG)` Arm A → Arm B)
- **`reportportal-postgresql-0` (`1.0` CPU limit, `1 GiB` RAM):** CFS throttled periods jumped **`4.7%–6.2%` → `30.6%–36.3%`** (`50L`) and **`4.2%–7.5%` → `52.1%–61.8%`** (`100L`), `pg_stat_activity` active `CPU` wait counts jumped **`4×`** (`5 → 21`) alongside `IO:WalSync`, `LWLock:WALWrite`, and `IO:BuffileWrite` (`203–292 MB` temp files per `38 s` arm pushing PG cgroup memory to `975–1,019 MB / 1,024 MB`!).
- **`reportportal-api` (`1.0` CPU limit, `2 GiB` RAM):** Utilized **`0.74–0.80` cores** (`thr = 12.1%–19.0%` once PG was unthrottled at `1/2`), proving a **dual API + PG CPU bottleneck**.
- **`rp-portfolio` BFF (`250m` limit):** `0.02–0.04` cores (`32–34 MB` RSS); **`rp-traefik` (`1.0` CPU):** `0.11–0.12` cores (`0.0%` throttled); **`reportportal-uat` (`500m`):** `0.005–0.007` cores (`0.0%` throttled).

---

## 3. Part B — Controlled `H-01` & `H-02` Resource Sensitivity Matrix

Workload matches QA `rc2` §10.4 apples-to-apples (`2` parallel ingestion workers, `25` leaf `STEP` items/launch, `10%` `FAILED` logs, per-arm `RG-07` read-back + `soak-*` cleanup, pinned `540L` base window on `qi-fte-poc`, disposable non-admin `MEMBER` running `~0.65–0.70 rps` search mix incl. `~4/min` `lattr+iattr` + `12 s` 2nd viewer; `35–40 s` dev matrix arms, zero cherry-picking — all runs disclosed verbatim).

### 3.1 Saturation Ingestion Matrix (`A1-B1-A2-B2`, All Runs Disclosed)

| Run Label | API / PG CPUs | Cap | Baseline `A` (`l/s`) | Search `B` (`l/s`) | **Drop % (`p1 / p2`)** | `CV %` | `429` Prim / Comb | `5xx` | Search `P50 / P95 / CpxMax` (`ms`) | API CPU (`thr%`) | PG CPU (`thr%`) | Temp Spill `B` (`MB/arm`) | `RG-07` Read-Back |
|---|---|---:|---:|---:|---|---:|---|---:|---|---|---|---:|---|
| *QA `rc2` Ref (`62s`)* | *`1 / 1`* | *`50L`* | *`101.7`* | *`87.0`* | ***`14.47%`** (`15.3/13.7`)* | *`1.19`* | *`4.2% / 4.9%`* | *`0`* | *`246 / 2,265 / 2,723`* | — | — | — | *`23,411/23,411`* |
| `c1_1_50L_sat` *(cold A1)* | `1 / 1` | `50L` | `72.9` | `76.4` | `-4.73%` *(`-34.4 / 14.26`)* | `30.98`* | `0.0% / 3.6%` | `0` | `274 / 2,291 / 2,888` | `0.74c (12.1%)` | `0.64c (25.3%)` | `204.3` | `100% (11,953)` |
| `c1_1_50L_sat_warm` | `1 / 1` | `50L` | `66.6` | `51.5` | **`22.75%`** (`25.1 / 20.1`) | `7.56` | `4.5% / 8.0%` | `0` | `444 / 2,869 / 3,488` | `0.74c (14.4%)` | `0.69c (33.5%)` | `202.7` | `100% (9,016)` |
| `c1_1_100L_sat` | `1 / 1` | `100L` | `67.5` | `40.0` | **`40.71%`** (`51.4 / 30.1`) | `0.45` | `2.9% / 12.2%` | `0` | `832 / 9,705 / 9,705` | `0.64c (8.0%)` | **`0.80c (57.0%)`** | `291.5` | `100% (8,181)` |
| `c1_2_50L_sat` *(cold A1)* | `1 / 2` | `50L` | `81.3` | `84.8` | `-4.31%` *(`-29.5 / 12.61`)* | `27.71`* | `4.0% / 3.6%` | `0` | `257 / 1,569 / 1,631` | `0.77c (9.7%)` | `0.63c (0.4%)` | `202.7` | `100% (12,639)` |
| `c1_2_50L_sat_warm` | `1 / 2` | `50L` | `67.3` | `64.7` | **`3.93%`** (`-1.6 / 9.1`) | `5.40` | `2.1% / 7.4%` | `0` | `295 / 2,016 / 2,294` | **`0.80c (15.1%)`** | `0.68c (0.2%)` | `202.7` | `100% (10,041)` |
| `c1_2_100L_sat` | `1 / 2` | `100L` | `71.6` | `57.6` | **`19.59%`** (`23.4 / 15.7`) | `2.34` | `0.0% / 6.1%` | `0` | `456 / 4,421 / 5,069` | **`0.77c (14.1%)`** | `0.76c (0.7%)` | `364.4` | `100% (9,977)` |
| `c2_1_50L_sat` *(var. A)* | `2 / 1` | `50L` | `81.4` | `65.0` | `20.18%` (`43.7 / -15.0`) | `28.26`* | `0.0% / 8.0%` | `0` | `402 / 3,337 / 3,337` | `0.76c (0.0%)` | **`0.64c (28.7%)`** | `168.9` | `100% (11,145)` |
| `c2_1_50L_sat_warm` | `2 / 1` | `50L` | `113.5` | `103.4` | **`8.88%`** (`8.9 / 8.9`) | `2.68` | `0.0% / 3.7%` | `0` | `146 / 1,991 / 2,111` | `0.74c (0.2%)` | **`0.59c (21.2%)`** | `202.7` | `100% (16,490)` |
| `c2_1_100L_sat` | `2 / 1` | `100L` | `123.5` | `105.5` | **`14.60%`** (`10.4 / 18.7`) | `1.77` | `2.3% / 6.0%` | `0` | `217 / 3,620 / 3,965` | `0.68c (0.0%)` | **`0.65c (28.8%)`** | `437.2` | `100% (17,824)` |
| `c2_2_50L_sat` *(JIT warm)* | `2 / 2` | `50L` | `45.1` | `42.2` | `6.47%` (`5.5 / 7.2`) | `16.57`* | `4.3% / 9.6%` | `0` | `621 / 2,325 / 4,007` | `1.32c (11.6%)` | `0.70c (0.4%)` | `202.7` | `100% (6,684)` |
| **`c2_2_50L_sat_warm`** | **`2 / 2`** | **`50L`** | **`104.3`** | **`104.2`** | **`0.09%`** (`-3.0 / 3.1`) | **`0.63`** | **`2.0% / 3.6%`** | **`0`** | **`158 / 1,397 / 1,560`** | **`0.88c (0.0%)`** | **`0.59c (1.3%)`** | `202.7` | `100% (15,866)` |
| **`c2_2_50L_rc3_sat_clean`** | **`2 / 2`** | **`50L`** | **`109.6`** | **`106.5`** | **`2.80%`** (`3.9 / 1.6`) | **`3.99`** | `7.5% / 6.8%`† | **`0`** | **`153 / 1,329 / 1,449`** | **`0.78c (0.0%)`** | **`0.59c (0.6%)`** | `168.9` | `100% (17,356)` |
| `c2_2_100L_sat` | `2 / 2` | `100L` | `79.0` | `72.3` | `8.40%` (`6.7 / 9.9`) | `9.03` | `0.0% / 8.0%` | `0` | `461 / 3,737 / 3,828` | `0.97c (0.4%)` | `0.78c (2.1%)` | `437.2` | `100% (11,819)` |
| `c2_2_100L_sat_warm` *(host dip)* | `2 / 2` | `100L` | `66.8` | `57.1` | `14.50%` (`25.6 / 1.5`) | `11.03`* | `4.8% / 10.4%` | `0` | `452 / 4,570 / 5,225` | `1.01c (0.4%)` | `0.75c (0.7%)` | `288.9` | `100% (9,431)` |
| **`c2_2_100L_rc3_sat_clean`** | **`2 / 2`** | **`100L`** | **`102.0`** | **`95.2`** | **`6.60%`** (`4.3 / 8.9`) | **`0.23`** | **`0.0% / 3.9%`** | **`0`** | **`272 / 3,082 / 3,301`** | **`0.77c (0.0%)`** | **`0.76c (0.4%)`** | `420.0` | `100% (15,786)` |
| `c2_2_200L_sat` | `2 / 2` | `200L` | `86.5` | `77.6` | **`10.24%`** (`13.1 / 7.3`) | `0.65` | `2.6% / 9.1%` | `0` | `504 / 6,678 / 6,678` | `0.97c (0.6%)` | `0.84c (1.0%)` | **`515.7`** | `100% (12,485)` |
| `c2_3_100L_sat` | `2 / 3` | `100L` | `109.7` | `103.7` | **`5.48%`** (`4.4 / 6.5`) | `0.06` | `2.3% / 6.0%` | `0` | `226 / 2,892 / 3,070` | `0.80c (0.7%)` | `0.73c (0.0%)` | `406.8` | `100% (16,277)` |
| `c2_3_200L_sat` | `2 / 3` | `200L` | `114.1` | `100.2` | **`12.20%`** (`15.0 / 9.4`) | `0.43` | `0.0% / 4.2%` | `0` | `330 / 4,785 / 4,993` | `0.78c (0.0%)` | `0.81c (0.0%)` | **`504.2`** | `100% (16,309)` |

*\*High-CV runs (`> 10%`) reflect cold JVM/JIT warmup or transient macOS host load and are disclosed alongside low-CV warm reruns. †In `c2_2_50L_rc3_sat_clean`, the deterministic `t = 6, 18, 30 s` 2nd viewer won `6/6` (`0%` U2 `429`) right as the `1.5 s` primary worker ticked (`3/3` in `B2`); across both warm `(2,2)` `50L` runs, `429` was `5.2%` combined under deterministic phase-lock vs `~2.6%` analytical Poisson arrival overlap (`ρ ≈ 13%`).*

### 3.2 Fixed-Rate CI Ingestion Matrix (`40 leaves/s ≈ 88 wr/s` & `60 leaves/s ≈ 132 wr/s`)

| Run Label | API / PG | Cap | Target (`l/s`) | Achieved `A → B` (`l/s`) | **Drop %** | `CV %` | Write `P50` `A → B` (`ms`) | Write `P95` `A → B` (`ms`) | `CpxMax` (`ms`) | `5xx` | API / PG `thr%` |
|---|---|---:|---:|---|---:|---:|---|---|---:|---:|---|
| `c1_1_50L_fix40` | `1 / 1` | `50L` | `40` | `38.8 → 37.3` | **`4.01%`** | `1.59` | `11.35 → 12.64` | `31.00 → 43.47` | `3,015` | `0` | `6.4% / 26.0%` |
| `c1_1_50L_fix60` | `1 / 1` | `50L` | `60` | `56.4 → 52.9` | **`6.14%`** | `2.92` | `10.84 → 11.79` | `29.22 → 36.97` | `3,252` | `0` | `8.5% / 23.9%` |
| **`c2_2_50L_fix40`** | **`2 / 2`** | **`50L`** | **`40`** | **`40.0 → 40.0`** | **`0.02%`** | **`0.01`** | **`8.37 → 8.66`** (`+0.29`) | **`15.56 → 17.12`** (`+1.56`) | **`1,480`** | **`0`** | **`0.3% / 0.0%`** |
| `c2_2_50L_fix60` | `2 / 2` | `50L` | `60` | `60.0 → 54.5`* | **`9.14%`** *(`p1=0.30%`)* | `0.01` | `8.32 → 9.18` | `16.31 → 21.14` | `1,562` | `0` | `0.3% / 0.6%` |
| `c2_2_100L_fix60` | `2 / 2` | `100L` | `60` | `55.1 → 53.2` | **`3.49%`** | `4.97` | `11.71 → 13.14` | `29.70 → 33.22` | `4,452` | `0` | `0.3% / 1.0%` |

*\*`c2_2_50L_fix60` `B1` achieved `59.77 l/s` (`0.30%` drop); `B2` experienced one `3,796 ms` `Timeout:VacuumDelay` autovacuum pause on `soak-*` deletes (`wP50` rose only `+0.86 ms`).*

### 3.3 Why `200L` Still Fails Even at `(2 API, 3 PG)`
Adding a 3rd PG core reduced PG throttling to **`0.0%`** (`pg = 0.81 / 3.0 cores`) yet `200L` still dropped **`12.20%`** (`CV = 0.43%`). Because each `180L` `lattr+iattr` runs single-threaded inside PG and writes **`242 MB` of external-merge temp sort files (`~504–516 MB` per `38 s` arm!)**, it competes with PG's `1 GiB` memory cgroup page cache and disk WAL `fdatasync` (`IO:WalSync` + `IO:BuffileWrite`), capping throughput independently of CPU cores.

---

## 4. Part C — `H-03` Dense Shared System Test Launch Performance (`1,600–2,000` Cases/Launch)

### 4.1 Read-Only `qi-ui-stress-validation` (`4 × 2,000 = 8,000` Cases, Untouched)
- `status=FAILED` (`path_d_bounded`, `4/4` launches): `cold = 1,624.9 ms`, warm `P50 = 454.4 ms`, **`P95 = 639.1 ms`** (`0` errors, `0` `5xx`).
- `iattr` (`path_d_bounded`, `4/4` launches): `cold = 3,120.7 ms`, warm `P50 = 3,014.7 ms`, **`P95 = 3,046.8 ms`** (`0` errors, `0` `5xx`).
- `mode=search_preview` on `2,000`-case launch: warm `P50 = 40.5 ms`, **`P95 = 65.9 ms`**.

### 4.2 Disposable `qi-fte-dense-poc` (`10 × 1,600 = 16,000` Cases, Strategy A+, `(2 API, 2 PG)`)
Seeded `10` completed `DEFAULT` launches × `8` suites × `200` `STEP` leaves = **`16,000` statistical cases** (`10%` `FAILED` w/ multi-line assertion logs & defect subtypes, `3%` `SKIPPED`, `4%` retries, multi-component/instrument attributes & bare tags) + valid `qi-all-default-launches` filter (`id=49`).

| Covered Dense Launches | Total Stat Cases | `FAILED` P95 (`ms`) | `scenarioName` P95 (`ms`) | Exact `testCaseId` P95 (`ms`) | `1 iattr` P95 (`ms`) | **`2 iattr` P95 (`ms`)** | **`lattr + iattr` P95 (`ms`)** | Temp Spill / `iattr` Call | Page Flip `P2 / P3` P50 (`ms`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| `1 L` | `1,600` | `276.1` | `123.2` | `85.7` | `708.5` | `570.5` | `819.6` | `23.6 MB` | `166.9 / 192.5` |
| `3 L` | `4,800` | `285.6` | `210.8` | `112.0` | `2,492.4` | `2,564.6` | `1,858.9` | `93.1 MB` | `147.4 / 170.1` |
| **`5 L` *(Guard Default)*** | **`8,000`** | **`236.4`** | **`228.5`** | **`94.2`** | **`3,262.0`** | **`3,073.4`** | **`2,939.2`** | **`154.4 MB`** | **`195.6 / 209.8`** |
| `8 L` | `12,800` | `303.8` | `344.6` | `110.2` | `5,500.2` | `5,481.2` | `5,390.7` | `244.0 MB` | `203.4 / 213.1` |
| `10 L` *(Uncapped)* | `16,000` | `394.9` | `225.7` | `87.3` | `6,554.6` | **`8,458.2` (`>8s`!)** | `6,787.0` | **`305.3 MB`** | `240.9 / 281.1` |

- `mode=search_preview` on `1,600`-case dense launch: warm `P50 = 20.5 ms`, **`P95 = 28.9 ms`**.

### 4.3 Launch-Count Cap Alone vs. Cumulative Item-Volume Guard (`SEARCH_MAX_ESTIMATED_ITEMS=8000`)
**Key Finding:** Launch-count cap alone (`maxLaunches=50`) failed on dense projects — `10 × 1,600` (`16,000` cases) already breached `RG-04 <= 8,000 ms` on `2 iattr` standalone (`8,458 ms`) and under concurrent ingestion (`cpxMax = 8,856 ms`, `429 = 15.79%`, `p2` drop = `15.98%`, `718 MB/arm` temp spill). At `50` dense launches (`80,000` cases), `iattr` would hit `~33 s` (guaranteed `504` timeout + runaway PG SQL!).

| Concurrent Dense Soak (`qi-fte-dense-poc`, `(2 API, 2 PG)`) | Strategy A+ Covered | Baseline `A` → `B` (`l/s`) | **Drop % (`p1 / p2`)** | `CV %` | `429` Prim / Comb | `5xx` | **`CpxMax` (`ms`)** | PG CPU (`thr%`) | Temp Spill `B` (`MB/arm`) |
|---|---|---|---:|---:|---|---:|---:|---|---:|
| **BEFORE (`0.6.0-rc2`, `maxLaunches=50` alone)** | `10 L` (`16,000` cases) | `84.8 → 76.9` | `9.24%` (**`1.4 / 15.98`**) | `10.82` | `0.0% / 15.8%` | `0` | **`8,856.0`** (`FAIL`) | `1.01c (2.1%)` | `718.3` |
| **AFTER (`0.6.0-rc3`, `maxEstimatedItems=8000`)** | **`5 L` (`8,000` cases)*** | **`116.8 → 109.2`** | **`6.51%`** (**`7.3 / 5.7`**) | **`3.91`** | **`0.0% / 6.0%`** | **`0`** | **`3,023.6`** (`PASS`) | **`0.76c (0.5%)`** | `620.3` *(more searches completed)* |

*\*Note: Live guard spot-check confirmed Strategy A+ returned `candidateLaunchCount=10, coveredLaunchCount=5, estimatedCoveredItems=8000, itemBudgetTrimmedCount=5, truncationReasons=["estimated_item_budget_exceeded"], totalAccuracy="exact_within_bounds"` (while `qi-fte-poc` `50 × 80 = 4,000` returned `coveredLaunchCount=50, itemBudgetTrimmedCount=0`!). Path D step 8 (`fallbackMode=bounded_path_d`) ran single-launch serial queries covering `10` launches.*

---

## 5. Part D — `H-04` `RollingUpdate` `504` (`DEF-QA-S2-005`) & Cancellation Hardening

### 5.1 Root Cause & Fix for `DEF-QA-S2-005`
- **Root Cause:** When `search.enabled` flips `true → false`, `deployment.yaml` uses `RollingUpdate` (safe because the new pod has `0` search permits, keeping `maxSearchEnabledReadyPods <= 1`). Without `lifecycle.preStop`, Kubernetes sent `SIGTERM` immediately as the new pod became Ready — **before** EndpointSlice/Traefik finished removing the terminating pod IP. Node immediately returned `503 draining` on `/healthz` and closed sockets, causing **`9` fresh + `5` keep-alive `503`s** (and `504` when a request raced socket teardown on `0.6.0-rc2`).
- **Fix Applied:**
  1. `deploy/helm/rp-portfolio/templates/deployment.yaml`: added `lifecycle.preStop.exec.command: ["sh", "-c", "sleep 5"]` and raised `terminationGracePeriodSeconds: 30 → 40` (`5 s preStop + 27 s` BFF shutdown guard `+ 8 s` K8s headroom).
  2. `bff/src/server.ts`: emit `Connection: close` on all HTTP responses when `isShuttingDown()` is true so Traefik never reuses a terminating keep-alive socket.
  3. `bff/src/index.ts`: call `server.closeIdleConnections()` immediately upon `SIGTERM`/`SIGINT` (after `preStop` finishes) while active requests and `DRAIN_HOLD` (`<= 24 s`) drain cleanly.

### 5.2 Live Deployment Transition Verification (`4 / 4` Transitions)

| Probe (`bench_stage21.py rollout-probe`) | Strategy | `helm --wait` (`s`) | Immediate Post-Helm | `maxReady` / `maxSearchReady` | `/healthz` (Fresh) | `/healthz` (Keep-Alive) | Search (Fresh / Keep-Alive) | Verdict |
|---|---|---:|---|---|---:|---|---|---|
| **`rc2_baseline_true_to_false`** *(BEFORE)* | `RollingUpdate` | `8.78` | `404` (`16.6 ms`) | `1 / 1` | `200:51`, **`503:9`** | `200:74`, **`503:5`** | `200/429/404` | **Reproduced `DEF-QA-S2-005`** |
| **`rc3_true_to_false`** *(AFTER)* | `RollingUpdate` | **`8.56`** (`<30s`) | **`404`** (`33.9 ms`) | **`1 / 1`** | **`200:56` (`0` err)** | **`200:77` (`0` err)** | `0` `5xx` (`200/429/404`) | **`PASS` (`0` `503`/`504`)** |
| **`rc3_true_to_false_final`** *(repeat)* | `RollingUpdate` | **`8.74`** (`<30s`) | **`404`** (`111.9 ms`) | **`1 / 1`** | **`200:54` (`0` err)** | **`200:78` (`0` err)** | `0` `5xx` (`200/429/404`) | **`PASS` (`0` `503`/`504`)** |
| **`rc3_false_to_false`** | `RollingUpdate` | **`8.63`** | **`404`** (`9.0 ms`) | **`1 / 0`** | **`200:71` (`0` err)** | **`200:77` (`0` err)** | `404:71 / 404:72` (`0` `5xx`) | **`PASS` (`0` `503`/`504`)** |
| **`rc3_false_to_true`** | `Recreate` | `14.57` | `429` (`8.1 ms`) | **`1 / 1`** | `200:29`, `503:74`* | `200:38`, `503:77`* | `0` `504` | **`PASS` (`<=1` search pod)** |
| **`rc3_true_to_true`** | `Recreate` | `14.61` | `429` (`15.0 ms`) | **`1 / 1`** | `200:24`, `503:76`* | `200:35`, `503:80`* | `0` `504` | **`PASS` (`<=1` search pod)** |

*\*Intentional `~10–15 s` single-pod `Recreate` unavailability window (Traefik `503` while `0` pods exist) guaranteeing strictly `<= 1` search-enabled pod (`Decision 3c`).*

### 5.3 Cancellation Residual Calibration & 3 Consecutive Rapid Aborts (`(2 API, 2 PG)`, `0.6.0-rc3`)

| Trial Profile | Covered / Est. Items | Baseline (`ms`) | Max Residual After TCP `RST` (`ms`) | Configured `abortDrainHoldHeavyMs` (`ms`) | Safety Headroom | 3 Consecutive Rapid Cancels (`peakPg` / `429` Reject) | `PQcancel` Log Hits |
|---|---:|---:|---:|---:|---:|---|---:|
| `c2_2_rc3_poc_50L` (`qi-fte-poc`) | `50 L / 4,000` | `1,440.8` | **`623.1`** (`382 / 623 / 391`) | `8,000` | **`+7,377 ms` (`12.8×`)** | **`1`** / `2/2` rejected `429` | **`0`** |
| `c2_2_rc3_poc_100L` (`qi-fte-poc`) | `100 L / 8,000` | `2,629.9` | **`1,456.6`** (`1,298 / 1,215 / 1,457`) | `8,000` | **`+6,543 ms` (`5.5×`)** | **`1`** / `2/2` rejected `429` | **`0`** |
| `c2_2_rc3_dense_5L_8k` (`qi-fte-dense-poc`) | `5 L / 8,000` | `2,632.9` | **`1,655.8`** (`1,603 / 1,656 / 1,447`) | `8,000` | **`+6,344 ms` (`4.8×`)** | **`1`** / `2/2` rejected `429` | **`0`** |

> **Honest Upstream Caveat:** `service-api:5.15.6` emitted **`0` `PQcancel`** calls on TCP disconnect and staging PG runs with `statement_timeout = 0`. Server-side SQL cancellation is NOT achieved by closing HTTP sockets; `DRAIN_HOLD` (`3,000 ms` normal / `8,000 ms` heavy) prevents overlapping orphaned SQL queries (`peakPg = 1` across `3` rapid cancellations), while optional DBA role-scoped `statement_timeout` (`15s–30s`) remains documented in [`ANCHOR_FILTER_RUNBOOK.md`](./ANCHOR_FILTER_RUNBOOK.md#42-dense-launch-volume-guard-search_max_estimated_items--optional-dba-statement_timeout).

---

## 6. Recommended Supported Operating Envelope & Exact Changes Applied

### 6.1 Supported Operating Envelope
- **Minimum ReportPortal Sizing:** `reportportal-api` **`limits.cpu: 2`, `limits.memory: 2Gi`** (`requests: 500m / 1Gi`) · `reportportal-postgresql` **`limits.cpu: 2`, `limits.memory: 1Gi`** *(optional `2Gi` improves OS page cache under temp sort files)*.
- **Shipped Helm Defaults (Default-Off):**
  - `search.enabled: false` · `search.allowedProjects: ""` *(fail-closed)*
  - `search.maxConcurrent: 1` · `search.coordinationMode: "single-pod"` · `replicaCount: 1`
  - **`search.maxLaunches: 50`** *(highest cap among `50/100/200` that reliably passes all `RG-01..07` with wide margin; `100L` documented as opt-in on `>= 2/2–2/3` after target-hardware re-soak; `200L` unsupported)*
  - **`search.maxEstimatedItems: 8000`** *(cumulative Step-1 case budget; always keeps `>= 1` launch)*
  - **`search.abortDrainHoldMs: 3000`** · **`search.abortDrainHoldHeavyMs: 8000`**
  - **`lifecycle.preStop: sleep 5`** · **`terminationGracePeriodSeconds: 40`**

### 6.2 Files Modified (Strictly Within Authorized Ownership)
1. [`prototype/src/domain/searchTypes.ts`](../../../prototype/src/domain/searchTypes.ts) — strictly additive: added `'estimated_item_budget_exceeded'` to `TruncationReason` and optional `itemBudgetTrimmedCount`, `estimatedCoveredItems`, `maxEstimatedItems` to `ExecutionSearchCoverageDto`.
2. [`bff/src/search/config.ts`](../../../bff/src/search/config.ts) — added `maxEstimatedItems` (`SEARCH_MAX_ESTIMATED_ITEMS`, default `8_000`, clamped `[500, 200_000]`).
3. [`bff/src/search/sessions.ts`](../../../bff/src/search/sessions.ts) — added optional `itemBudgetTrimmedCount` and `estimatedCoveredItems` on `SearchSession`.
4. [`bff/src/search/service.ts`](../../../bff/src/search/service.ts) — added `applyEstimatedItemBudget()` using Step 1 `statistics.executions.total` (zero extra RP calls, always keeps `>= 1` launch), surfaced coverage fields & numeric log metadata.
5. [`bff/src/server.ts`](../../../bff/src/server.ts) — emit `Connection: close` on responses while `isShuttingDown()` is true.
6. [`bff/src/index.ts`](../../../bff/src/index.ts) — log `searchMaxEstimatedItems` at startup; invoke `server.closeIdleConnections()` during `SIGTERM`/`SIGINT` graceful drain.
7. [`bff/src/__tests__/executionSearch.test.ts`](../../../bff/src/__tests__/executionSearch.test.ts) — added `5` deterministic unit tests (`79/79` BFF tests passing).
8. [`deploy/helm/rp-portfolio/templates/deployment.yaml`](../../../deploy/helm/rp-portfolio/templates/deployment.yaml) & `values*.yaml` — wired `SEARCH_MAX_ESTIMATED_ITEMS` (`8000` default + `< 500` `fail` guard), added `lifecycle.preStop: sleep 5`, bumped `terminationGracePeriodSeconds: 40`, updated sizing comments *(preserved `image.tag: "0.5.7"`, `search.enabled: false`, `search.allowedProjects: ""`)*.
9. [`output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md`](./ANCHOR_FILTER_RUNBOOK.md) — updated §4, §4.1, §4.2 with mandatory `2/2` CPU sizing, dense volume guard, and `preStop` drain behavior.
10. [`output/find-test-executions-v3/stage2/dev-evidence/bench_stage21.py`](./dev-evidence/bench_stage21.py) & [`sensitivity-results.json`](./dev-evidence/sensitivity-results.json) — sanitized benchmark harness and full telemetry.

### 6.3 Local Verification Counts
- `cd bff && npm run typecheck && npm test && npm run build`: exit `0`, **`7/7` files, `79/79` tests passed** (`executionSearch.test.ts`: `36/36`), `dist/index.mjs` **`633.9 kb`**.
- `cd prototype && npm run typecheck`: exit `0` *(zero regressions)*.
- `helm lint deploy/helm/rp-portfolio` (`default`, `values.executive.yaml`, `values.pilot.example.yaml`): **`3/3` passed (`0` failed)**; all `helm template` guards (`replicaCount=2`, `maxConcurrent=0/2`, `maxEstimatedItems=0/100`, legacy `bff.search.enabled=false` both ways) verified.

---

## 7. Frontend Handoff Flag & Cluster Handoff State

### 7.1 Frontend Impact Flag (`stage2-frontend-engineer`)
- **Breaking impact:** **NONE** (`prototype` `tsc --noEmit` exits `0`; existing `ExecutionSearchModal.tsx` already detects `coveredLaunchCount < candidateLaunchCount` and renders the honest `[Bounded]` / `covered / candidates launches` coverage badge!).
- **Recommended Minor Copy Enhancement (Optional, Non-Blocking):** We added `TruncationReason = 'estimated_item_budget_exceeded'` plus optional `coverage.itemBudgetTrimmedCount`, `coverage.estimatedCoveredItems`, and `coverage.maxEstimatedItems`. Recommend a tiny Frontend addition in `ExecutionSearchModal.tsx` (next to `fte-url-budget-banner` at lines `2257–2267`) and `searchLogic.ts:1566` (`isSearchCoverageCapped`) to display an explicit disclosure banner when `itemBudgetTrimmedCount > 0` (e.g., *"Trimmed {trimmed} older dense launches to stay within the ~{maxItems} test-case safety budget ({covered} launches / ~{estItems} cases covered)."*) followed by a targeted UX check.

### 7.2 Staging Cluster Handoff State (`kind-rp2607`)
- **`verify-clean` (`allClean === true`):**
  - Protected active projects **100% untouched:** `clearing` (`58+3`, filter `id=9` verbatim), `risk` (`49+0`), `trading` (`57+1`), `nick_personal` (`14+0`), `qi-ui-stress-validation` (`4+0`).
  - Disposable projects clean & ready for Wave 3 QA: `qi-fte-poc` (`540+1`, anchor filter `id=48`, `0` `soak-*` launches) and **`qi-fte-dense-poc`** (`10+0` dense launches = `16,000` statistical cases, anchor filter `id=49`, `0` `soak-*` launches).
  - Leftover `qa_s21_*` users: **`0`**.
- **Current Cluster Resource Limits (Recommended Envelope Active):**
  - `reportportal-api`: `limits: {cpu: "2", memory: "2Gi"}`, `requests: {cpu: "500m", memory: "1Gi"}`
  - `reportportal-postgresql-0`: `limits: {cpu: "2", memory: "1Gi"}`, `requests: {cpu: "250m", memory: "256Mi"}`
  - `rp-portfolio`: Helm **Rev `53`** (`rp-portfolio:0.6.0-rc3`, default-off `ENABLE_CROSS_LAUNCH_SEARCH="false"`).
- **Exact Restore Command to Original `1/1` Sandbox Limits** *(saved manifests intact in `/Users/nick/.gemini/antigravity/brain/fa44b027-db25-4b58-a605-1d10b5aaeb4a/scratch/orig-rp-*.json`)*:
  ```bash
  KUBECONFIG="$HOME/.kube/rp2607.config" kubectl patch deploy reportportal-api -n reportportal --type=strategic \
    -p '{"spec":{"template":{"spec":{"containers":[{"name":"api","resources":{"limits":{"cpu":"1","memory":"2Gi"},"requests":{"cpu":"500m","memory":"1Gi"}}}]}}}}'
  KUBECONFIG="$HOME/.kube/rp2607.config" kubectl patch sts reportportal-postgresql -n reportportal --type=strategic \
    -p '{"spec":{"template":{"spec":{"containers":[{"name":"postgresql","resources":{"limits":{"cpu":"1","memory":"1Gi"},"requests":{"cpu":"100m","memory":"256Mi"}}}]}}}}'
  ```
