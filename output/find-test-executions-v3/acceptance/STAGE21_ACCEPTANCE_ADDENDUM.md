# Checkpoint 2 (Round 2 — Stage 2.1 / `0.6.0-rc3`) — Acceptance Addendum: Find Test Executions MVP

> **GOVERNANCE STATUS: `CHECKPOINT 2 (ROUND 2 — STAGE 2.1 / 0.6.0-rc3) — PENDING HUMAN RELEASE ACCEPTANCE · PILOT / PRODUCTION ROLLOUT NOT AUTHORIZED`**  
> **Document ID:** `QI-FTE-V3-CP2-ADD-002` · **Version:** `1.0.0-stage2.1-rc3` · **Date:** `2026-12-07` *(completed `2026-12-08 00:33 +08:00`)*  
> **Parent Package:** [CHECKPOINT_2_RELEASE_PACKAGE.md](./CHECKPOINT_2_RELEASE_PACKAGE.md) (`0.6.0-rc2` Round 1 `HOLD`) · **Sign-Off Ledger (Round 2 Unsigned / Pending):** [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md) (`6.0.0-cp2-r2-pending`)  
> **Overall Readiness Recommendation:** **`READY FOR CONTROLLED PILOT APPROVAL — CONDITIONAL ON MANDATORY DEPLOYMENT ENVELOPE`** *(requires **`>= 2 CPU` `reportportal-api` + `>= 2 CPU` `reportportal-postgresql`**, `search.maxConcurrent=1`, `search.maxLaunches=50`, `search.maxEstimatedItems=8000`, `search.abortDrainHoldHeavyMs=8000`, `preStop: sleep 5`, `terminationGracePeriodSeconds=40`, single pilot project first)*  
> **Non-Delegability Notice:** Per [REPORTPORTAL_V3_AGENT_HANDOFF.md](../../REPORTPORTAL_V3_AGENT_HANDOFF.md#L8), independent `84/84` QA & UX passes **DO NOT** authorize opening Controlled Pilot or Production Rollout. **Staging has been restored default-off (`Helm Rev 57`). Only an explicit initiating-user confirmation unlocks pilot activation.**

---

## 1. Resource Sensitivity Benchmark (`H-01`) & Principal Bottleneck

- **Principal Root Cause ([`STAGE21_INVESTIGATION_AND_CHANGES.md §2`](../stage2/STAGE21_INVESTIGATION_AND_CHANGES.md#L22-L63)):** **Not** a missing index. Three compounding factors drive `lattr+iattr` contention:
  1. ReportPortal `service-api:5.15.6` jOOQ builds a **3-way `LEFT OUTER JOIN` Cartesian product** (`item_attribute` × `launchAttribute` × `statistics` = **`~92×` intermediate rows**) executed **twice** per HTTP `GET /item` (`SELECT` + `COUNT(*)`).
  2. PostgreSQL `work_mem = 4 MB` forces **`external merge Disk` temp spill** (**`67.6 MB`** @ `50L`, **`145.8 MB`** @ `100L`, **`242.2 MB`** @ `180L`, **`305.3 MB`** @ `10×1,600` dense per single `iattr` HTTP call).
  3. On the `1/1` sandbox, **both** `reportportal-postgresql` (`26–62%` CFS throttled) and `reportportal-api` (`12–19%` CFS throttled) starved concurrently (`rp-portfolio` BFF used only `0.02–0.04c`).

### Factorial `(API CPU, PG CPU)` Sensitivity Matrix (`qi-fte-poc`, Warm Low-CV Runs, `A-B-A-B`)

| Tier `(API / PG CPU)` | Cap | Workload | Baseline `A → B` (`l/s`) | **Drop %** (`CV %`) | `429` Prim / Comb | `CpxMax` (`ms`) | API CPU (`thr%`) | PG CPU (`thr%`) | Spill `B` (`MB/arm`) |
|---|---:|---|---|---:|---|---:|---|---|---:|
| **`1 / 1`** *(QA `rc2`)* | `50L` | Saturated (`224 wr/s`) | `101.7 → 87.0` | **`14.47%`** (`1.19`) | `4.2% / 4.9%` | `2,723` | *(throttled)* | *(throttled)* | — |
| `1 / 1` *(dev)* | `50L` / `100L` | Saturated | `66.6→51.5` / `67.5→40.0` | **`22.75%`** / **`40.71%`** | `4.5/8.0%` / `2.9/12.2%` | `3,488` / `9,705` | `14.4%` / `8.0%` | **`33.5%` / `57.0%`** | `203` / `292` |
| `1 / 1` *(dev)* | `50L` | Fixed `40 / 60 l/s` | `38.8→37.3` / `56.4→52.9` | `4.01%` / `6.14%` | — | `3,015` / `3,252` | `6.4%` / `8.5%` | `26.0%` / `23.9%` | — |
| `1 / 2` *(dev)* | `50L` / `100L` | Saturated | `67.3→64.7` / `71.6→57.6` | `3.93%` / **`19.59%`** | `2.1/7.4%` / `0.0/6.1%` | `2,294` / `5,069` | **`15.1%` / `14.1%`** | `0.2%` / `0.7%` | `203` / `364` |
| `2 / 1` *(dev)* | `50L` / `100L` | Saturated | `113.5→103.4` / `123.5→105.5` | `8.88%` / **`14.60%`** | `0.0/3.7%` / `2.3/6.0%` | `2,111` / `3,965` | `0.2%` / `0.0%` | **`21.2%` / `28.8%`** | `203` / `437` |
| **`2 / 2`** *(dev `rc3`)* | **`50L`** | Saturated / Fixed `40` | `109.6→106.5` / `40.0→40.0` | **`2.80%`** / **`0.02%`** | `7.5/6.8%`† / — | **`1,449`** / **`1,480`** | **`0.0%`** / `0.3%` | **`0.6%`** / **`0.0%`** | `169` |
| **`2 / 2`** *(QA `rc3`)* | **`50L`** | **`W1` Sat (`6×62s`) / `W2` `45 l/s`** | `108.3→101.3` / `44.6→44.4` | **`6.38%`** (`4.33`) / **`0.45%`** (`0.11`) | **`2.6% / 7.0%`** / **`2.7% / 6.0%`** | **`1,607`** / **`1,558`** | **`0.0%`** / **`0.0%`** | **`0.05%`** / **`0.0%`** | — |
| `2 / 2` *(dev `rc3`)* | `100L` | Saturated / Fixed `60` | `102.0→95.2` / `55.1→53.2` | `6.60%` / `3.49%` | `0.0/3.9%` / — | `3,301` / `4,452` | `0.0%` / `0.3%` | `0.4%` / `1.0%` | `420` |
| `2 / 2` / `2 / 3` | **`200L`** | Saturated | `86.5→77.6` / `114.1→100.2` | **`10.24%`** / **`12.20%`** | `2.6/9.1%` / `0.0/4.2%` | `6,678` / `4,993` | `0.6%` / `0.0%` | `1.0%` / **`0.0%`** | **`516` / `504`** |

*†Deterministic `12 s` 2nd-viewer phase-lock; `c2_2_50L_sat_warm` measured `0.09%` drop (`CV=0.63%`, `429` `2.0%/3.6%`). Scaling only one service leaves the other throttled; scaling **both** to `(2, 2)` eliminates throttling (`0.0%` API, `<= 0.6%` PG).*

---

## 2. Supported Operating Envelope & Recommended Deployment Config

| Component / Setting | Mandatory Minimum / Default (`0.6.0-rc3`) | Status / Notes |
|---|---|---|
| **`reportportal-api`** | **`>= 2 CPU` / `2 GiB` RAM** *(req `500m / 1 GiB`)* | **Mandatory.** Legacy `(1, 1)` CPU remains **UNSUPPORTED** for saturated continuous search. |
| **`reportportal-postgresql`** | **`>= 2 CPU` / `1 GiB` RAM** *(`2 GiB` recommended for sort cache)* | **Mandatory.** Optional DBA role-scoped `statement_timeout` (`15s–30s`) documented in Runbook §4.2. |
| **`rp-portfolio` pod** | `250m` CPU / `256 MiB` RAM (`replicaCount: 1`, `coordinationMode: "single-pod"`) | Observed usage `0.02–0.04c` (`32–34 MB` RSS). |
| **Default-Off Feature Flags** | **`search.enabled: false`**, **`search.allowedProjects: ""`** | Strict fail-closed (`0` projects enabled); Helm guards reject `replicaCount > 1`, `maxConcurrent < 1`, `maxEstimatedItems < 500`, and fail closed on both `search.enabled=false` & legacy `bff.search.enabled=false`. |
| **Search Bounds & Safety** | **`search.maxConcurrent: 1`**, **`search.maxLaunches: 50`**, **`search.maxEstimatedItems: 8000`**, **`search.abortDrainHoldMs: 3000`**, **`search.abortDrainHoldHeavyMs: 8000`**, **`search.anchorPostCheck: true`** | Plus **`lifecycle.preStop: ["sh","-c","sleep 5"]`** and **`terminationGracePeriodSeconds: 40`** (`5 s preStop + 27 s` BFF guard `+ 8 s` K8s headroom). |

---

## 3. Search Coverage (`H-02`: `50`/`100`/`200`) & Dense Shared System Test Launches (`H-03`)

- **Why `maxLaunches=50` + `maxEstimatedItems=8000`:** `iattr` cost scales linearly with **total leaf cases** (`~0.41 ms/case`, `~19 KB temp spill/case`), not launch count alone. Zero-extra-RPC `applyEstimatedItemBudget()` uses Step 1 `launch.statistics.executions.total` (always keeping `>= 1` launch):
  - **Independent Instrument launches (`qi-fte-poc`, `80`/L):** `50 × 80 = 4,000 <= 8,000` → **completely untrimmed** (`itemBudgetTrimmedCount = 0`, `fte-item-budget-banner` absent).
  - **Dense Shared System Test Launches (`qi-fte-dense-poc`, `10 × 1,600 = 16,000`):** Without the guard, `10L` breached `RG-04` standalone (`2 iattr = 8,458 ms`) and hit `8,856 ms` / `15.98%` pair-2 drop / `15.79%` `429` under soak. With `maxEstimatedItems=8000`, Strategy A+ auto-trims `10L → 5L` (`8,000` cases), cutting dev soak `cpxMax` **`8,856 → 3,024 ms`** (QA `3,741 ms`) & QA soak drop to **`8.80%`** (`RG-01` PASS; `800/800` & `400/400` exact tuple reconciliation; read-only `qi-ui-stress-validation` `4×2,000` Path D `1,623/1,623` exact, `iattr P95 = 2,785 ms`).
- **Why not `100L` or `200L` default:** `100L` passes `RG-01` (`5.48%–6.60%` uncontended) but doubles `iattr` runtime (`~3.3 s`) & temp spill (`~420 MB/arm`), pushing multi-viewer `429` to `6–10%` (opt-in only after target-hardware re-soak). **`200L` fails `RG-01` (`10.24%–12.20%`) even at `(2 API, 3 PG)` with `0%` CPU throttling** due to `~504–516 MB/arm` temp-sort disk I/O contention.
- **Live Chrome `158` UX Verification of `fte-item-budget-banner` ([`STAGE2_UX_VERIFICATION_REPORT.md §11`](../ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md#L225-L239)):** **`PASS` (`0` new defects; `36/36` PNGs inspected).** Plain-language `29 px` info banner (`en-GB`, `zh-CN`, `zh-TW`/`zh-HK`), `0`-match capped honesty, Light **`14.16:1` (AAA)** / Dark **`12.55:1` (AAA)**, amber `[Bounded]` `6.11:1` / `7.54:1`, zero trigger on normal projects (`4,000 <= 8,000`).

---

## 4. Cancellation & Deployment Safety (`H-04`)

- **Mid-SQL TCP `RST` Cancellation & Rapid `3×` Aborts (`STAGE21_QA_ADDENDUM.md §5.1`):**
  - `qi-fte-poc` (`50L / 4,000`): single residuals **`723 / 894 ms`** (`1` bg-query outlier `4,302 ms`, `maxPgEl 486–521 ms`; dev max `623 ms`) vs `8,000 ms` heavy hold (`+7,106 ms` typical / **`8.9×` headroom**).
  - `qi-fte-dense-poc` (`5L / 8,000`): residuals **`1,886 / 1,956 / 2,249 ms`** (dev max `1,656 ms`) vs `8,000 ms` heavy hold (`+5,751 ms` / **`3.6×` headroom**).
  - Rapid `3×` consecutive cancels on **both** datasets: **`peakPg = 1`**, `2/2` rapid follow-ups rejected `429 Retry-After: 8`.
  - **Honest Upstream Distinction:** `service-api:5.15.6` emits **`0` `PQcancel`** and PG runs with `statement_timeout = 0`. Closing HTTP sockets does **not** terminate PG SQL; BFF `DRAIN_HOLD` prevents overlapping orphaned SQL (`peakPg = 1`), while optional DBA role-scoped `statement_timeout` remains in Runbook §4.2.
- **Zero-`504` Live Deployment Transitions (`DEF-QA-S2-005 VERIFIED_FIXED` — `STAGE21_QA_ADDENDUM.md §5.2`):**
  - `true → false` kill switch (`RollingUpdate` + `preStop: sleep 5` + `Connection: close` + `closeIdleConnections()`): **`8.68 s` (`< 30 s`)**, **`94/94`** fresh `/healthz` + **`96/96`** keep-alive `/healthz` + **`121/121`** search (`200/429/404`) → **`0` `503`, `0` `504`, `0` socket errors**, immediate post `404` (`9.3 ms`).
  - `false → true` (`14.61 s`) & `true → true` (`12.85 s`, `Recreate`): **`maxReady = 1`**, **`maxSearchReady = 1`**, **`0` `504`**, **`0` socket errors**.

---

## 5. Final Release-Gate Results (`H-05` · `0.6.0-rc1 → rc2 → rc3`)

| Gate | Threshold | `rc1` (`1/1`, `200L`) | `rc2` (`1/1`, `50L`) | **`rc3` (`2/2` CPU, `50L`, `8,000` item budget — Independent QA)** | Final `rc3` Verdict |
|---|---|---:|---|---|---|
| **RG-01** CI drop | `<= 10.0%` | `21.61%` (`FAIL`) | `14.47%` (`FAIL`) | **`W1` (`6×62s`, sat `238 wr/s`): `6.38%`** (`CV=4.33%`) · **`W2` (fixed `45 l/s`): `0.45%`** (`CV=0.11%`) · **`Dense` (`5L=8k`, `4×62s`): `8.80%`** (`CV=4.21%`) | **`PASS`** *(on `>= 2/2` CPU)* |
| **RG-02** `429` rate | `< 5.0%` | `11.8/21.3%` (`FAIL`) | `4.23/4.94%` (`PASS`) | **`W3a` single-user: `0.0%`** (`0/11`) · **Primary `c=1`:** `W1` **`2.63%`**, `W2` **`2.70%`**, `Dense` **`4.41%`**. **Multi-viewer *(disclosed)*:** `W1/W2/Dense` comb `6.98%/5.95%/5.13%`, **`W3b` (`3` viewers @ `10–15 s`): `11.11%` (`3/27`, Erlang-B `c=1, queueMax=0` boundary!)**. `W3c` `3×5` bursts: `3/3` PASS (`1×200+4×429` + `200` recovery). | **`PASS`** *(single/primary; `W3b` boundary disclosed)* |
| **RG-03** 1st-pg `P95` | `<= 3,000 ms` | `376.37 ms` | `195.64 ms` | `50L`: **`283.95 ms`** · `Dense 5L`: **`206.65 ms`** · `stress 4×2k`: **`418.94 ms`** | **`PASS`** |
| **RG-04** Complex `P95` | `<= 8,000 ms` | `6,037.25 ms` | `1,097.99 ms` | `50L`: **`1,219.08 ms`** (soak max `1,607 ms`) · `Dense 5L`: **`3,052.33 ms`** (soak max `3,741 ms`) · `stress`: **`2,785.18 ms`** | **`PASS`** |
| **RG-05** Unexp. `5xx` | `0.0%` | `1.64%` (`FAIL`) | `0.0%` (`PASS`) | **`0.0%`** across all operational runs (`W1` `0/129`, `W2` `0/84`, `W3` `0/53`, `Dense` `0/78`, LAT `0/215`, writes `0/91,333`) *(1 edge case: `DEF-QA-S21-001` P2)* | **`PASS`** *(operational)* |
| **RG-06** Peak PG SQL | `<= 1` | `1` (`PASS`) | `1` (`PASS`) | **`1`** across `W2`, `Dense`, and `H-04` rapid `3×` aborts (`50L` & `Dense`) | **`PASS`** |
| **RG-07** Read-back | `100.0%` | `39,217/39,217` | `23,411/23,411` | **`91,333 / 91,333` (`100.0%`, `0` write errs · `153,961 / 153,961` cumulative!)** | **`PASS`** |

- **Canonical Inventory (`4.2.0-stage2.1-rc3`):** **`84 / 84` PASS (`0 FAIL · 0 NOT_RUN · 0 BLOCKED`)** · Local checks: `bff/` `79/79` (`633.9 kb`), `prototype/` `179/179` (`ExecutionSearchModal` lazy `30.14 kB` gzip JS + `9.13 kB` gzip CSS), `helm lint` `3/3`, live UX `19/19` PASS (`0` open UX defects; `3` `page.route()` fault-injected UI cases `TC-UX-008/011/019` disclosed).

---

## 6. Traceable Release Candidate (`H-06`) & Default-Off Restoration

- **Git & Inputs:** Base `v1.1-product-craft` @ `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`v0.5.7` untouched in `CURRENT_RELEASE.md`, `RELEASE_MANIFEST.json`, `Chart.yaml`, `package.json`; uncommitted tree pending CP2) · Tracked diff SHA256 `5feefad77849626fa48ab7894b780541a3cdebe0667924ef1d2420c207765593` (`157,313 B`) · **`44 / 44`** hashed build inputs independently verified (`0` mismatches) in [`RC3_TRACEABILITY_MANIFEST.json`](../stage2/RC3_TRACEABILITY_MANIFEST.json).
- **Container Image:** **`rp-portfolio:0.6.0-rc3`** · Docker config `sha256:d6eb7d4b84229eb0dd4267695dd99cf04733744051b876739acaeda7375dd708` · OCI import `sha256:2afdfe9be93e49a7600cd28b95a917387491fbcd54ac28cf8d29802f4dc7b995` · **`165,659,061 B`** (`linux/arm64`).
- **Live Staging Posture (Default-Off Verified):** **Helm Rev `57`** (`rp-portfolio-6fdc5c59fb-gk2xv`, `searchEnabled=false`, `searchAllowedProjectsCount=0`, unauth `401`, auth `404 search_feature_disabled`, **`0` endpoint-swap `504`s**, `0` log leaks across `41` fresh lines). Rollback baseline `v0.5.7` intact at **Helm Rev `18`**.
- **Optional Staging Sandbox Restore to Original `1/1` CPU Limits** *(only if reverting staging cluster capacity after review)*:
  ```zsh
  KUBECONFIG="$HOME/.kube/rp2607.config" kubectl patch deploy reportportal-api -n reportportal --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"api","resources":{"limits":{"cpu":"1","memory":"2Gi"},"requests":{"cpu":"500m","memory":"1Gi"}}}]}}}}'
  KUBECONFIG="$HOME/.kube/rp2607.config" kubectl patch sts reportportal-postgresql -n reportportal --type=strategic -p '{"spec":{"template":{"spec":{"containers":[{"name":"postgresql","resources":{"limits":{"cpu":"1","memory":"1Gi"},"requests":{"cpu":"100m","memory":"256Mi"}}}]}}}}'
  ```

---

## 7. Remaining Limitations, Unexecuted Items & Non-Blocking `P2` Edge Case

- **`DEF-QA-S21-001` (`P2` — Open, Non-Blocking for Pilot):** On dense `5L = 8,000` launches, querying a launch-only tag as a Case tag (`0` survivors across all `8,000` rows) entered refill page 4 with `~2.8 s` left (`>= 150 ms` check at `bff/src/search/service.ts:1394`) and hit `504 upstream_timeout` (`12,023 ms`) instead of returning `200 partial_coverage` (`deadline_exceeded`, `nextCursor`). Recommended v1.1 fix: stop refill when `pagesFetched >= 1 && remainingMs() < lastPageElapsedMs * 1.2`.
- **Multi-viewer `c=1, queueMax=0` boundary (`W3b`):** `3` simultaneous continuous viewers (`27` queries/min) hit **`11.11%`** fail-fast `429` (matching theoretical Erlang-B `10.8%`, `0` `5xx`, `Retry-After: 2`). Single-user (`0.0%`) and primary streams (`2.63%–4.41%`) stay well under `5%`.
- **Unexecuted scope:** `Tier XL` (`1,620L / 129,600`) & `Stress` (`3,000L / 300,000`) **`UNEXECUTED`**; live VoiceOver/NVDA & physical Retina `Cmd+` zoom unexecuted.
- **Pre-existing / hygiene notes:** `BUG-EXT-01` (`bff/src/rpClient.ts:371`, untouched & bypassed); `DEF-QA-S2-006` (`0.5.7` strings frozen until CP2 approval); disposable `qi-fte-dense-poc` **DELETED (`404`)**, clean `qi-all-default-launches` `id=48` on `qi-fte-poc`, all `5` active projects untouched (`0` leftover users/soak launches, `+0` RP pod restarts).

---

## 8. Checkpoint 2 Round 2 Decision Options, Commands & Evidence Index

Reply directly in conversation with **one** option (logged verbatim in [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md)):
1. **Option B — `APPROVE CONTROLLED PILOT` *(Recommended, conditional on `>= 2/2` CPU envelope)***: Authorize enabling `rp-portfolio:0.6.0` on **1 named pilot project** (e.g. `clearing`) with `maxLaunches=50`, `maxEstimatedItems=8000`, `maxConcurrent=1`, `abortDrainHoldHeavyMs=8000`, and release version bump (`0.6.0`).
2. **Option A — `HOLD`**: Keep default-off (Rev `57`) pending `DEF-QA-S21-001` or additional changes.
3. **Option C — `REJECT / ROLL BACK`**: Execute `helm rollback rp-portfolio 18 -n rp-portfolio --wait` to frozen `v0.5.7`.

```zsh
# Enable ONLY after explicit Checkpoint 2 Round 2 approval (requires >= 2 CPU API + >= 2 CPU PG)
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values \
  --set search.enabled=true --set-string search.allowedProjects="clearing" \
  --set search.maxLaunches=50 --set search.maxEstimatedItems=8000 --set search.abortDrainHoldHeavyMs=8000

# Emergency kill switch (< 30 s, 0 504s verified) & full Helm rollback to frozen v0.5.7 (Rev 18)
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values --set search.enabled=false
helm rollback rp-portfolio 18 -n rp-portfolio --wait --timeout 120s
```

- **Evidence Index:** [STAGE21_QA_ADDENDUM.md](../stage2/qa-evidence/STAGE21_QA_ADDENDUM.md) · [STAGE21_INVESTIGATION_AND_CHANGES.md](../stage2/STAGE21_INVESTIGATION_AND_CHANGES.md) · [RC3_TRACEABILITY_MANIFEST.json](../stage2/RC3_TRACEABILITY_MANIFEST.json) · [STAGE2_UX_VERIFICATION_REPORT.md §11](../ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md#L225-L239) · [TEST_CASE_INVENTORY.md](../qa/TEST_CASE_INVENTORY.md) (`4.2.0-stage2.1-rc3`) · [ANCHOR_FILTER_RUNBOOK.md](../stage2/ANCHOR_FILTER_RUNBOOK.md) · [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md)
- **`0.6.0-rc3` Live UX Screenshots (`3 / 3`):** [rc3_dense_item_budget_1440.png](../ux-verification/stage2/screenshots/rc3_dense_item_budget_1440.png) · [rc3_dense_0match_budget_1440.png](../ux-verification/stage2/screenshots/rc3_dense_0match_budget_1440.png) · [rc3_dense_item_budget_dark_zhTW_1440.png](../ux-verification/stage2/screenshots/rc3_dense_item_budget_dark_zhTW_1440.png)
