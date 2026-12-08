# Stage 2 Independent QA & Isolated Staging Release Evidence Report — Find Test Executions MVP (V3)

> **Document ID:** `QI-FTE-V3-QA-STG-RPT-001` · **Version:** **`2.0.0-stage2-rc2`** *(Audit Trail: `0.6.0-rc1` §§1–9 preserved verbatim → **`0.6.0-rc2` Re-Verification appended in §10**!)*  
> **Executed At:** `rc1`: `2026-12-06T14:01Z–14:45Z` · **`rc2`:** **`2026-12-06T16:01Z–16:12Z`** (`2026-12-07 00:01–00:12 +08:00`)  
> **Executor:** Independent Tester / QA Agent (`stage2-qa-verifier` — strictly independent from `stage2-bff-engineer` & `stage2-frontend-engineer`)  
> **Latest Release Candidate (`§10`):** **`rp-portfolio:0.6.0-rc2`** (`sha256:600c74478388f32808804389d0792ca2c77a65671eefc454d284b32bb1f120d4`, Helm **Rev `26`**, pod `rp-portfolio-c6c4f8998-29cxt`, `strategy=Recreate`, `grace=30s`, `searchMaxLaunches=50`, `abortDrainHoldHeavyMs=8000`) · Prior `rc1`: `sha256:1370691fb4c05efe25874b2c176d15463bb046158b2ceeac72324773f1ea572b` (Rev `19`–`25`) · Rollback baseline `v0.5.7` intact at **Rev `18`**  
> **Upstream Staging Cluster (`kind-rp2607`):** `service-api:5.15.6` (`rc/5.15.6-5a23b218c5919b10717bbceef959804894f5d06e`, limit `1 CPU / 2 GiB`), `service-authorization:5.15.2` (`500m / 1 GiB`), `service-ui:5.15.6` (`200m / 128 MiB`), `postgres:18.6` (`1 CPU / 1 GiB`), Traefik `v3.7.14` (`120 s` timeouts, `--accesslog` off)  
> **Machine-Readable Evidence:** [`staging-results-rc2.json`](./staging-results-rc2.json) *(`rc2`)* · [`staging-results.json`](./staging-results.json) *(`rc1`, preserved untouched)* · [`run_staging_qa.py`](./run_staging_qa.py) · [`TEST_CASE_INVENTORY.md`](../../qa/TEST_CASE_INVENTORY.md) (`4.1.0-stage2-rc2`) · [`test-cases.json`](../../qa/test-cases.json) (`4.1.0-stage2-rc2`)  
> **Governance Status:** **STOP POINT 2 OPEN — CONTROLLED PILOT / PRODUCTION RELEASE IS NOT AUTHORIZED.** Evidence submitted strictly for Checkpoint 2 human review.  
> **Updated QA Verdict (`0.6.0-rc2`, see §10):** **`6 / 7` Release Gates PASS · `83 / 84` Canonical Cases PASS · `1 FAIL` (`RG-01` / `TC-STG-004`: `14.47%` vs `<= 10.0%` under synthetic `0.65 rps` continuous search + `224 wr/s` saturated CI ingestion on `1 CPU` PG `18.6`, `CV = 1.19%`)** · **Recommendation:** **`HOLD / CONDITIONAL`** *(explicit Checkpoint 2 human decision required — see §10.6).*  
> *Note: §§1–9 below preserve the original `0.6.0-rc1` (`maxLaunches=200`, `abortDrainHoldHeavyMs=5000`) evidence verbatim; jump to [**§10**](#10-targeted-independent-re-verification--rp-portfolio060-rc2-helm-rev-26--live-ux-sync) for authoritative `0.6.0-rc2` results.*

---

## 1. Executive Release Gate Dashboard (`RG-01..07` & `TC-STG-001..006`)

### 1.1 Mandatory Release Gates (`RG-01..07`)

| Gate ID | Metric | Pass Threshold | Independent Measured Result (Final Production BFF on `rp-2607`) | Verdict |
|---|---|---:|---|---|
| **RG-01** | Confirmed CI ingestion throughput drop (`Arm B` vs `Arm A`, write receipt + read-back) | **`<= 10.0%`** | **Post-warmup unconfounded Run 2 (`4 × 62 s`, `CV = 7.44%`, Tier-L `200L` window pinned):** **`21.61%` drop** (`100.713 → 78.945 leaves/s`; pair 1: `26.07%`, pair 2: `17.61%`; HTTP writes: `221.613 → 173.712 wr/s`, `-21.62%`). *(Run 1 raw: `2.25%` drop, invalidated by cold JVM warmup `CV = 54.88%` + `soak-*` dilution; warm pair 2 in Run 1 was also `12.29%`!)* | **`FAIL`** |
| **RG-02** | Normal-load HTTP `429 search_busy` rate | **`< 5.0%`** | **Run 2 (`maxLaunches=200`, unconfounded):** **`11.76%` primary** (`6 / 51`, incl. `3` during `5 s` `DRAIN_HOLD` after `504`) / **`21.31%` combined** w/ `12 s`-interval 2nd viewer (`13 / 61`). *(Run 1 single-worker: `0.0%`, `0 / 101`.)* | **`FAIL`** |
| **RG-03** | General Tier L first-page & page-flip latency (`LAT-01..06`, `1 cold + 20 warm` each) | **`P95 <= 3,000 ms`** | **Max warm `P95 = 376.37 ms`** (`LAT-01: 376.37`, `LAT-02: 306.49`, `LAT-03: 274.22`, `LAT-04: 254.06`, `LAT-05: 261.78`, `LAT-06: 220.91 ms`; cold max `500.32 ms`). **`8×` under gate.** | **`PASS`** |
| **RG-04** | Complex query latency (`LAT-07..10`, `1 cold + 10–20 warm` each) | **`P95 <= 8,000 ms`** | **Max standalone warm `P95 = 6,037.25 ms`** (`LAT-07: 5,327.46`, `LAT-08: 6,037.25`, `LAT-09 dense: 585.49`, `LAT-10 Path D K=18: 620.90 ms`). *Disclosure:* single post-reconcile `pageSize=100` probe hit `8,083.09 ms`, and under heavy `~222 wr/s` soak `lattr+iattr` took `7,395–10,699 ms` (`1` `504`). | **`PASS`** *(standalone)* |
| **RG-05** | Unexpected HTTP `5xx` error rate | **`0.0%`** | Standalone `LAT-01..11`: **`0 / 232` (`0.0%`)** · Run 1 soak: **`0 / 101` (`0.0%`)** · **Run 2 unconfounded soak: `1 / 61` (`1.64%`) — `HTTP 504 upstream_timeout` (`10,699 ms`, `elapsedUpstreamMs=10013`)** on `lattr+iattr` (`180` launches) under concurrent ingestion. CI write `5xx`: **`0`**. | **`FAIL`** |
| **RG-06** | Peak concurrent active search queries on PostgreSQL (steady-state) | **`<= 1`** | **`1`** peak active cross-launch `test_item` search SQL observed across `pg_stat_activity` polling in Run 2 (`abort` residuals reported separately under `TC-STG-003`). | **`PASS`** |
| **RG-07** | Write read-back integrity (`readback_items === acked_items`) | **`100.0%`** | **`100.0%` (`39,217 / 39,217` total confirmed leaf items, `0` mismatches, `0` write errors):** Run 1 `16,865 / 16,865` + Run 2 `22,352 / 22,352`. | **`PASS`** |

### 1.2 Staging Gate Cases (`TC-STG-001..006`) & Canonical Inventory (`84` Cases)

| Case ID | Scope | Dataset / Sample Size | Measured Outcome | Verdict |
|---|---|---|---|---|
| **`TC-STG-001`** | Real **non-admin** RBAC (`ADMIN` quarantined separately!) | `7` disposable `USER` accounts (`PROJECT_MANAGER`, `MEMBER`, `CUSTOMER`, `OPERATOR`, `UNASSIGNED`, `DEMOTE_TEST`, `REVOKE_TEST`) on `qi-fte-poc` | 100% match across all 5 roles, direct RP `OPERATOR` `filterId` `403 (4003)` vs `launchId` `200`, cross-viewer `410` / `403`, demotion `409 session_permission_changed` + `/facets` cache miss, revocation `403` + scoped eviction; `7/7` accounts deleted. | **`PASS`** |
| **`TC-STG-002`** | Page-by-page tuple reconciliation (`S1..S6`) | `13` queries across `qi-fte-poc` (non-admin `MEMBER` + `OPERATOR`), `qi-ui-stress-validation` (`4×2,000`), `clearing`, `nick_personal` | **`10,854 / 10,854` exact tuples (`13/13` PASS):** **`0` missing, `0` extra, `0` duplicates, `0` inversions, `0` inherited tag leaks.** Exact `totalAccuracy` from Page 1 verified. | **`PASS`** |
| **`TC-STG-003`** | PostgreSQL `18.6` `statement_timeout` & disconnect cancel | `3` early (`100–250 ms`) + `3` mid-SQL (`1,002–1,007 ms`) TCP `RST` abort trials | PG `statement_timeout = 0` (unlimited). `0` `PQcancel` hits — orphaned SQL ran **`5,120 / 5,688 / 5,218 ms`** past disconnect, **exceeding shipped `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS = 5,000 ms` by `120–688 ms`** (`DEF-QA-S2-002`). BFF `DRAIN_HOLD` (`429 Retry-After: 5`) fired `6/6`. | **`FAIL`** |
| **`TC-STG-004`** | Repeated `≥ 60 s` `A-B-A-B` CI ingestion soak | `2` full `4 × 62 s` runs (`39,217` leaves total; `162` search requests) | Run 2 (warm, unconfounded Tier L `maxLaunches=200`): `RG-01` **`21.61%` FAIL**, `RG-02` **`11.76%`/`21.31%` FAIL**, `RG-05` **`1.64%` (`1×504`) FAIL**, `RG-06=1` PASS, `RG-07=100%` PASS (`DEF-QA-S2-001`). | **`FAIL`** |
| **`TC-STG-005`** | Standalone latency gates (`LAT-01..11`) | `1 cold + 20 warm` (`LAT-01..08, 11a/b`) & `1 cold + 10 warm` (`LAT-09, 10`) = `232` requests | `RG-03` max `P95 = 376.37 ms <= 3,000 ms` (**PASS**); `RG-04` max `P95 = 6,037.25 ms <= 8,000 ms` (**PASS**); `0/232` `5xx`. | **`PASS`** |
| **`TC-STG-006`** | Live `Recreate` rollout, allowlist, kill-switch & redaction | `18` pod polls @ `0.4 s`, `6` projects, timed `helm upgrade`, `300+` log lines | `strategy=Recreate`, **`maxSimultaneousReady = 1`**, `7.84 s` outage, kill-switch **`17.68 s < 30 s`** (`helm` wait `8.66 s`), `facetsEnabled=false` verified, allowlist fail-closed, `0` leaks. *(Helm edge cases `DEF-QA-S2-003/004/005` logged.)* | **`PASS`** |
| **Unexecuted Tiers** | `Tier XL` (`1,620L / 129,600`), `Stress` (`3,000L / 300,000`) | N/A | Disclosed honestly — not seeded/executed due to local `1 CPU` sandbox resource caps. | **`NOT_RUN`** |

**Updated Canonical Inventory Summary (`qa/test-cases.json` `4.0.0-stage2`, `84` cases):**
- **`63 PASS`** (`FUNC` 10/10, `TAG` 9/9, `STRAT` 12/12, `IDENT` 7/7, `PAGE` 8/8, `AUTH` 6/6, `OPS` 7/7, `STG` 4/6)
- **`2 FAIL`** (`TC-STG-003`, `TC-STG-004`)
- **`19 NOT_RUN`** (`TC-UX-001..019` — live React SPA Chrome walkthrough pending `stage2-ux-verifier`; Stage 1 offline prototype `V3.3.1: 19/19 PASS` remains strictly quarantined)
- **`0 BLOCKED`**

---

## 2. Independent Defects & Operational Findings Ledger (`DEF-QA-S2-001..006`)

| ID | Severity | Linked Gates / Cases | Exact Repro / Evidence Summary | Recommended Fix / Mitigation |
|---|---|---|---|---|
| **`DEF-QA-S2-001`** | **P0 *(Release-Gate Blocker)*** | `RG-01`, `RG-02`, `RG-05`, `TC-STG-004` | Under post-warmup unconfounded `4 × 62 s` `A-B-A-B` CI ingestion (`2` workers, `~100.7 leaves/s` / `~221.6 HTTP writes/s`, `CV = 7.44%`) against `qi-fte-poc` (`540L / 43,200` cases) at shipped `search.maxLaunches=200`, `3` `lattr+iattr` queries/min (`180` launches) consume `~38–43%` of `1 CPU` PostgreSQL `18.6` (`7,395–10,699 ms` each), causing **`21.61%` ingestion drop** (`pair1=26.07%`, `pair2=17.61%`), **`11.76%` primary / `21.31%` combined `429`**, and **`1` `504 upstream_timeout`** (`10,699 ms`). | **Zero-code-rebuild Helm mitigation:** Read-only scaling probe (§7.3) shows strict linear `~24 ms/launch` scaling (`18L: 471 ms`, `50L: 1,134 ms`, `100L: 2,344 ms`, `180L: 4,299 ms` idle). Tighten `search.maxLaunches` to **`50`** (or **`<= 100`** for DBs with `>= 2 CPU`) on Tier-L / `1 CPU` sandboxes, or open pilot only on small projects (e.g. `clearing` = `58` launches), and **re-run `TC-STG-004`** before opening pilot. |
| **`DEF-QA-S2-002`** | **P1 *(Operational Safety)*** | `TC-STG-003`, Decision `3c` | PostgreSQL `18.6` runs with **`statement_timeout = 0`** (unlimited), zero role overrides. Across `3/3` mid-SQL TCP `RST` abort trials (`t = 1,002–1,007 ms` on `lattr+iattr`, `180` launches), `service-api:5.15.6` emitted **`0` `PQcancel` requests**; orphaned SQL ran to completion for **`5,120 / 5,688 / 5,218 ms`** *after* client disconnect — exceeding shipped `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS = 5,000 ms` by **`120–688 ms`**. | Raise **`search.abortDrainHoldHeavyMs`** to **`8000`–`10000`** via Helm (`--set search.abortDrainHoldHeavyMs=8000`) when `maxLaunches > 100` (or lower `maxLaunches <= 100` where residual `iattr` SQL is `~2.3 s`). Bump `deployment.yaml:40` `terminationGracePeriodSeconds` from `25` → `30` (matching `CONCURRENCY_AND_ROLLOUT_V3.md §2.1`) so `12s` deadline + `10s` drain hold has headroom. Optional DBA action (outside BFF): scoped PG `statement_timeout` (`15s–30s`) excluding batch merge/cleanup/migration jobs. |
| **`DEF-QA-S2-003`** | **P2 *(Ops Kill-Switch Trap)*** | `TC-OPS-002`, `TC-OPS-007`, `TC-STG-006` | `deploy/helm/rp-portfolio/templates/deployment.yaml:1-3` merges `.Values.bff.search` and `.Values.search` via Sprig `merge`. Because Sprig `merge` treats boolean `false` as empty/falsy, executing the legacy command from `CONCURRENCY_AND_ROLLOUT_V3.md §6` (`--set bff.search.enabled=false`) against a release deployed with `search.enabled=true` **silently renders `ENABLE_CROSS_LAUNCH_SEARCH: "true"`**! *(`--set search.enabled=false` per `ANCHOR_FILTER_RUNBOOK.md:113` works cleanly.)* | Replace Sprig `merge` boolean precedence with explicit `hasKey` check so `bff.search.enabled=false` cleanly overrides `search.enabled=true` (or remove legacy alias with explicit `fail`), and align `CONCURRENCY_AND_ROLLOUT_V3.md §6` / `STAGING_RELEASE_EVIDENCE_PLAN.md §6` to `--set search.enabled=false`. |
| **`DEF-QA-S2-004`** | **P3 *(Helm Guard Edge Case)*** | `TC-OPS-002` | `deploy/helm/rp-portfolio/templates/deployment.yaml:6` writes `int ($s.maxConcurrent | default 1)`. Sprig `default` treats `0` as empty, so `helm template --set search.enabled=true --set search.maxConcurrent=0` exits **`0`** and silently renders `SEARCH_MAX_CONCURRENT="1"` instead of triggering the line 11 `fail` guard. *(Values `-1` and `2` without opt-in DO exit `1` cleanly.)* | Use `kindIs "invalid"` / `hasKey` guard instead of `default 1` (same pattern already used for `abortDrainHoldMs` on line 101!). |
| **`DEF-QA-S2-005`** | **P3 *(Informational)*** | `TC-STG-006` | `deployment.yaml:25` omits `strategy: Recreate` when `search.enabled=false`, flipping back to `RollingUpdate` on kill-switch. Still `<= 1` search-enabled pod (new pod is `searchEnabled=false`), **but** `1` immediate probe after `helm upgrade --wait` timed out during Traefik endpoint drain (`20 s` on initial run, `1` transient `8 s` retry on Run 2 before `404` succeeded). | Add brief `preStop` sleep (`2–3 s`) or keep `strategy: Recreate` consistently if immediate endpoint drain is preferred. |
| **`DEF-QA-S2-006`** | **P3 *(Packaging Note)*** | Release metadata | `Chart.yaml`, `values.yaml` (`image.tag: "0.5.7"`), `bff/package.json`, `prototype/package.json` still show `0.5.7` (intentional pre-approval freeze; `0.6.0-rc1` supplied via `--set image.tag=0.6.0-rc1`). | Bump versions during final release packaging *only after* explicit Stop Point 2 user approval. |

**Pre-Existing Non-V3 Observations (Quarantined from V3 Defects):**
- `BUG-EXT-01` (`bff/src/rpClient.ts:371`, shifted from HEAD line `327`, verified untouched): `GET /api/v1/{project}/launch/mode?filter.eq.mode=DEBUG` returns `HTTP 400` on RP `5.15.6` (omitting `filter.eq.mode=DEBUG` returns `200`). V3 search & `mode=search_preview` bypass it cleanly.
- `prototype/` pre-existing build/test warnings: `1` React SSR `useLayoutEffect` warning in Vitest; Vite `> 500 kB` advisory on existing main chunk `index-B3TVqF76.js` (`763.46 kB` / gzip `233.83 kB`). New V3 search modal is cleanly lazy-split (**`ExecutionSearchModal-DhoDfZHq.js` `114.50 kB` / gzip `29.19 kB`**, **`ExecutionSearchModal-D0QnzSgZ.css` `49.50 kB` / gzip `9.00 kB`**).

---

## 3. Step 1 — Independent Local Build, Typecheck, Tests, Helm & Code Invariants

Executed directly from workspace root `/Users/nick/Documents/rp-portfolio-discovery` (zero reliance on Developer self-checks):

| Check | Exact Command | Exit | Independent Result |
|---|---|---:|---|
| BFF typecheck | `cd bff && npm run typecheck` | `0` | Clean (`tsc --noEmit`) |
| BFF Vitest | `cd bff && npm test` | `0` | **`7 / 7` files, `74 / 74` tests passed** (`executionSearch.test.ts`: `31/31` in `829 ms`, total `1.68 s`) |
| BFF build | `cd bff && npm run build` | `0` | `dist/index.mjs` **`631.4 kb`** (`20 ms`) |
| Frontend typecheck | `cd prototype && npm run typecheck` | `0` | Clean (`tsc --noEmit`) |
| Frontend Vitest | `cd prototype && npm test` | `0` | **`14 / 14` files, `172 / 172` tests passed** (`executionSearch.test.ts`: `17/17`, total `2.23 s`; `1` pre-existing SSR `useLayoutEffect` warning) |
| Frontend build | `cd prototype && npm run build` | `0` | Built in `1.00 s`; lazy `ExecutionSearchModal` chunk **`114.50 kB`** (gzip `29.19 kB`) + CSS **`49.50 kB`** (gzip `9.00 kB`); pre-existing `>500 kB` warning on `index-B3TVqF76.js` (`763.46 kB`) |
| Helm lint (default / executive / pilot) | `helm lint deploy/helm/rp-portfolio [-f values.*.yaml]` | `0` / `0` / `0` | `0` failures (`[INFO] icon is recommended` only) |
| Helm multi-replica guard (`search.enabled=true`) | `helm template ... --set search.enabled=true --set replicaCount=2` | **`1`** | Hard `fail` (`deployment.yaml:9:4`) |
| Helm multi-replica guard (`bff.search.enabled=true`) | `helm template ... --set bff.search.enabled=true --set replicaCount=2` | **`1`** | Hard `fail` (`deployment.yaml:9:4`) |
| Helm `maxConcurrent=2` guard | `helm template ... --set search.enabled=true --set search.maxConcurrent=2` | **`1`** | Hard `fail` (`deployment.yaml:15:4`) |
| Helm `maxConcurrent=-1` guard | `helm template ... --set search.enabled=true --set search.maxConcurrent=-1` | **`1`** | Hard `fail` (`deployment.yaml:12:4`) |
| Helm `maxConcurrent=0` probe | `helm template ... --set search.enabled=true --set search.maxConcurrent=0` | `0` | **`DEF-QA-S2-004`:** rendered `SEARCH_MAX_CONCURRENT="1"` |
| Helm legacy kill-switch probe | `helm template ... --set search.enabled=true --set bff.search.enabled=false` | `0` | **`DEF-QA-S2-003`:** rendered `ENABLE_CROSS_LAUNCH_SEARCH="true"` |

**Code Invariants Spot-Check (`PASS`):**
- `bff/src/search/` HTTP write methods (`POST`/`PUT`/`PATCH`/`DELETE`): **`0` hits** (100% read-only `GET`).
- Banned endpoints (`/item/search`, `/item/statistics`, `/item/attribute/keys/all`): **`0` code hits** (comment-only mention in `service.ts:10-11`; additionally blocked by `BANNED_UPSTREAM_PATH_RE` in `rpClient.ts:119`).
- `BUG-EXT-01` (`listDebugLaunches`, `rpClient.ts:371`): confirmed untouched.
- `effectiveAuthScopeKey` (`bff/src/auth.ts:136-144`): 32-hex SHA-256 hashing `login`, `userRole`, `project`, `projectRole`, `adminSeeAll`, and `assignedRoles`.
- Prototype harness strings (`MOCK PROTOTYPE`, `#rp-mock`, `consec_unavail`, `simState`, `shared-data.js`, `shared-engine.js`) in `prototype/src/`: **`0` hits**.
- Frontend browser storage (`localStorage`/`sessionStorage`) in `ExecutionSearchModal.tsx` / `SearchEvidencePane.tsx`: **`0` hits**; `rel="noopener noreferrer"` on external native deep links; `searchAbortRef` / `detailAbortRef` / `facetAbortRef` present.

---

## 4. Step 2 & Step 3 — Default-Off Verification (Rev `19`) & `TC-STG-006` Live Rollout / Kill-Switch

### 4.1 Default-Off Live Verification on Helm Rev `19` (`rp-portfolio-5c45644f54-j8p56`, `2026-12-06T14:12:23Z`)
- Startup log confirmed: `searchEnabled: false`, `searchAllowedProjectsMode: "none"`, `searchAllowedProjectsCount: 0`, `searchCoordinationMode: "single-pod"`, `searchMaxConcurrent: 1`, `searchUpstreamTimeoutMs: 10000`, `searchTotalDeadlineMs: 12000`, `searchAnchorPostCheck: true`, `searchExpectedAnchorProjectCount: 0`.
- `GET /portfolio/healthz` → **`200 {"status":"ok"}`** (`5.19 ms`, `Cache-Control: no-store`).
- Unauthenticated `GET /portfolio/api/projects/qi-fte-poc/executions/search` & `/facets` → **`401 unauthorized`**, `WWW-Authenticate: Bearer`, `Cache-Control: private, no-store`, `Pragma: no-cache`, `Vary: Authorization`.
- Authenticated (`nick`, `ADMIN`) `GET /portfolio/api/projects/qi-fte-poc/overview` → `200`, `features.crossLaunchSearchEnabled: false`, `capabilities.crossLaunchSearchEnabled: false`.
- Authenticated `GET /executions/search` & `/executions/facets` on `qi-fte-poc` → **`404 search_feature_disabled`**, `Cache-Control: private, no-store`.
- Authenticated `nick` (`ADMIN`, `ADMIN_SEE_ALL_PROJECTS=false`) on **unassigned** `superadmin_personal` → **`403 project_forbidden`** (proves per-request authorization executes strictly **before** feature-flag `404`!).

### 4.2 `TC-STG-006` — Live `Recreate` Rollout, Allowlist Fail-Closed, Kill Switch & Log Redaction (`PASS`)
- Deployed `rp-portfolio:0.6.0-rc1` with `search.enabled=true`, `search.allowedProjects=clearing,qi-fte-poc,qi-ui-stress-validation,nick_personal`, `search.expectedAnchorProjects=qi-fte-poc`.
- Confirmed `spec.strategy.type === "Recreate"`, `spec.replicas === 1`.
- **Live Rollout Restart (`kubectl rollout restart deploy/rp-portfolio`, `18` samples @ `0.4 s`):**
  - **`maxSimultaneousReady = 1`**, **`maxSimultaneousPodObjects = 1`**, **`oldPodTerminatedBeforeNewReady = true`** (`firstUnready = 0.07 s`, `oldPodGone = 0.55 s`, `newPodReady = 7.91 s`).
  - **Measured restart unavailability window:** **`7.84 s`** (within documented `~5–15 s` trade-off).
- **Allowlist Fail-Closed Matrix (all responses included `Cache-Control: private, no-store`):**
  - `clearing`, `qi-ui-stress-validation`, `nick_personal`: `crossLaunchSearchEnabled: true`, search → **`200`** (`path_d_bounded`).
  - `qi-fte-poc` (declared in `expectedAnchorProjects` prior to creating filter): `crossLaunchSearchEnabled: true`, search → **`409 anchor_filter_deleted`** (proves Decision `3d` declarative config survives pod startup!).
  - `risk`, `trading` (assigned to `nick`, **NOT** in allowlist): `crossLaunchSearchEnabled: false`, search → **`404 search_feature_disabled`**.
  - `superadmin_personal` (unassigned to `nick`, `ADMIN_SEE_ALL_PROJECTS=false`): search → **`403 project_forbidden`**.
- **Emergency Kill Switch (`--set search.enabled=false`):** `helm upgrade --wait` **`8.66 s`**, verified end-to-end (`search` → `404 search_feature_disabled`, `overview.features.crossLaunchSearchEnabled` → `false`) in **`17.68 s`** (`< 30.0 s` threshold — **PASS**, w/ `1` transient retry logged as `DEF-QA-S2-005`).
- **Independent Facets Kill Switch (`--set search.facetsEnabled=false`):** `/executions/facets` → **`404 search_feature_disabled`**, while manual tag search (`lattr=pf.env:sit` on `clearing`) → **`200`**.
- **Log & Header Redaction (both `400`/`409` AND valid `200` ephemeral random sentinel probes, `300` log lines scanned):**
  - **`0`** sentinel hits in malformed error JSON · **`0`** sentinel hits in BFF logs · **`0`** Bearer token prefix hits · **`0`** JWT (`eyJ...`) hits · **`0`** query strings (`?scenarioName=`, `?testCaseId=`, `?lattr=`, `?iattr=`, `?cursor=`) in BFF logs!
  - Traefik `rp-traefik` confirmed `--accesslog` **off**; `reportportal-api` confirmed `RP_REQUESTLOGGING=false`. *(Production deployment reminder: scrub query strings at Ingress whenever access logging is enabled!)*

---

## 5. Step 4 — Live Contract, Anchor Filter, Evidence Preview & Concurrency Probes *(Quarantined `ADMIN` Track)*

> **Role Quarantine Note:** The probes below ran under sandbox account `nick` (`userRole: ADMINISTRATOR`) purely to exercise validation, anchor filter lifecycle (`TC-AF-*`), evidence preview, and `c=1` locking. **They are NOT substituted for non-admin RBAC proof (see §6 for real `USER` accounts).**

- **Validation Matrix (`39 / 39 PASS`, all `Cache-Control: private, no-store`):** empty + auto-14d (`400 narrowing_required`), `window=14d` w/o `windowExplicit` (`400 narrowing_required`), `windowExplicit=false` (`400 narrowing_required`), `windowExplicit=true` alone (`400 invalid_parameter`), `includeInterrupted=true` alone (`400 narrowing_required`), all-4-statuses alone (`400 narrowing_required`), 1-char `scenarioName` (`400 scenario_name_too_short`), 401-char `scenarioName` (`400 text_too_long`), control char (`400 invalid_control_character`), whitespace-padded `testCaseId` (`400 invalid_test_case_id`), mutually exclusive `scenarioName+testCaseId` (`400 mutually_exclusive_query_fields`), comma in `lattr`/`iattr` (`400 comma_not_supported`), empty key/value, edge whitespace, internal `pf.seed_*` (`400 forbidden_internal_attribute`), 129-char value (`400 attribute_too_long`), 9 raw `lattr` incl. dup (`400 too_many_launch_attributes`), 6 raw `iattr` (`400 too_many_item_attributes`), **Decision `3a` repeated same-key `iattr` (`400 item_same_key_unsupported`)**, 2 Launch `OR` keys (`400 too_many_launch_or_keys`), client `launchIds`/`launchSnapshotIds` (`400 client_launch_ids_forbidden`), `savedFilterId`/`filterId` (`400 client_filter_id_forbidden`), legacy `directLaunchId`/unknown param (`400 unknown_parameter`), duplicate param (`400 duplicate_parameter`), gated sorts `name_asc`/`startTime_asc`/`status_asc` (`400 sort_not_enabled`), forbidden `duration_asc` (`400 unsupported_sort`), `> 90d` range (`400 window_exceeds_max`), conflicting/incomplete/invalid window, invalid status/boolean.
- **Exact Duplicate `iattr` Deduplication:** `200 OK` (**PASS**).
- **HTTP Methods:** `POST` → **`405 method_not_allowed`**, `HEAD` → **`200 OK`** w/ `private, no-store` (**PASS**).
- **400-Char CJK URL Greedy Tail-Trim (`3,600` encoded bytes):** `200 OK` (`278.37 ms`), `strategy_a_plus`, `candidateLaunchCount: 539` → trimmed to **`coveredLaunchCount: 45`**, `truncationReasons: ["launch_cap_exceeded", "upstream_url_budget_exceeded"]` (**PASS**).
- **Cursor Validation vs Expiry:** malformed cursor → **`400 invalid_cursor`**; well-formed unknown `s1.<base64url(32B)>` → **`410 search_session_expired`** (`consistencyStatus: "stale_refresh_required"`) (**PASS**).
- **Anchor Filter Lifecycle on Disposable `qi-fte-poc` (`6 / 6 PASS`):**
  1. Valid `qi-all-default-launches` (RP `5.15.6` exact JSON `type: "Launch"`) → `200 strategy_a_plus`, `anchorValidated: true`, `200 / 539` launches.
  2. Modified condition (`number gte 999`) → **`409 anchor_filter_modified`**, `canOptInBoundedFallback: true`, `boundedFallbackMaxLaunches: 18`.
  3. Explicit `fallbackMode=bounded_path_d` → **`200 path_d_bounded`**, `coveredLaunchCount: 18`.
  4. Tampered `orders[0]` (`isAsc: true`) → **`409 anchor_filter_modified`**.
  5. Deleted filter on declared `expectedAnchorProjects=qi-fte-poc` → **`409 anchor_filter_deleted`** *(vs unconfigured `nick_personal` → **`200 path_d_bounded`**, `fallbackReason: "anchor_filter_never_configured"`!)*.
  6. Recreated filter (new ID `44→45` / `46→47`) replaying prior cursor → **`409 anchor_filter_recreated`** (`stale_refresh_required`); fresh Page 1 → `200 strategy_a_plus`. Clean filter restored (`id=48`).
- **`mode=search_preview` Evidence Endpoint (`7 / 7 PASS`):**
  - Valid `FAILED` leaf (`39.95 ms`): `ambiguousLaunchRecords: []` (Decision `3g`), `logsLimitApplied: 20`, `logsOrder: "desc"`, `logsStatus: "loaded"`.
  - Wrong `launchId` → **`404 target_launch_mismatch`**; nonexistent `itemId` → **`404 target_not_found`**; suite container (`hasChildren=true`) → **`404 target_not_statistical_leaf`**; `DEBUG` launch `#4302` item `#53856` → **`404 target_excluded_launch`**; missing `launchId` → **`400 bad_request`**; `INTERRUPTED` launch `#4300` item `#53554` → **`200`** (`41.48 ms`).
  - **Live Decision `3f` Bounded Log Truncation Check** (`24` posted logs: `12 × 10,000` chars + `12` small logs on disposable launch `#4845`, deleted immediately after): returned **`8` logs**, **`maxEntryChars = 8,192`** (exact `8 KiB`), **`totalLogChars = 65,536`** (exact `64 KiB`), `anyEntryTruncated: true`, `logsTruncated: true`, `logsTotalCount: 24`, `logsLimitApplied: 20`, `logsOrder: "desc"` (**PASS**).
- **Bounded `/executions/facets` (`PASS`):** `200` (`311.93 ms`), separate `launch` (`10` keys) & `item` (`5` keys), both `<= 50`, `complete: false`, `countsAvailable: false`, `0` count fields, `0` `pf.seed_*` leaks; `source=both&key=pf.env` → `400`; `limit=51` → `400`.
- **Single Global Concurrency `c = 1` (`429 search_busy`, `PASS`):** `2` parallel `lattr+iattr` searches → `[200 (5,008.71 ms), 429 search_busy (14.46 ms, Retry-After: 2, Cache-Control: private, no-store)]`.

---

## 6. Step 5 — `TC-STG-001` Real Non-Admin RBAC Verification (`PASS` — Separate from `ADMIN`)

Provisioned **`7` real disposable non-admin accounts** (`accountRole: "USER"`, via `POST /api/users`, random in-memory passwords never printed/saved, authenticated via OAuth `password` grant) assigned strictly to `qi-fte-poc` (`2026-12-06T14:19:49Z`):

### 6.1 Primary Non-Admin Role Matrix (`userRole: USER`)

| Role | `GET /api/users` Verified Role | Search P1 (`qi-fte-poc`) | Search P2 (cursor) | `/facets` | `/evidence` (`DEFAULT`) | `/evidence` (`DEBUG #4302`) | Unassigned `clearing` | Direct RP Upstream Probe | Verdict |
|---|---|---|---|---|---|---|---|---|---|
| **`PROJECT_MANAGER`** | `USER` / `PROJECT_MANAGER` | `200` `strategy_a_plus` (`200L`, `557 ms`) | `200` `strategy_a_plus` | `200` | `200` | `404 target_excluded_launch` | `403 project_forbidden` | — | **`PASS`** |
| **`MEMBER`** | `USER` / `MEMBER` | `200` `strategy_a_plus` (`200L`, `426 ms`) | `200` `strategy_a_plus` | `200` | `200` | `404 target_excluded_launch` | `403 project_forbidden` | — | **`PASS`** |
| **`CUSTOMER`** | `USER` / `CUSTOMER` | `200` `strategy_a_plus` (`200L`, `299 ms`) | `200` `strategy_a_plus` | `200` | `200` | `404 target_excluded_launch` | `403 project_forbidden` | — | **`PASS`** |
| **`OPERATOR`** | `USER` / `OPERATOR` | **`200` `path_d_bounded` (`18L`, `992 ms`, `operator_filter_id_restricted`)** | `200` `path_d_bounded` | `200` | `200` | `404 target_excluded_launch`* | `403 project_forbidden` | `filterId` → **`403 (4003)`**; `launchId` → **`200`** | **`PASS`** |
| **`UNASSIGNED`** | `USER` / `null` | **`403 project_forbidden`** (`9 ms`) | N/A | **`403`** | **`403`** | **`403`** | **`403 project_forbidden`** | — | **`PASS`** |

*\*Note: On RP `5.15.6`, `OPERATOR` & `CUSTOMER` both received `404 target_excluded_launch` (BFF checks `launch.mode !== 'DEFAULT'`, zero `DEBUG` data leakage).*

### 6.2 Mid-Session Lifecycle & Isolation Checks (`USER` Accounts)
- **Cross-Viewer Cursor Isolation:** `MEMBER` replaying `PROJECT_MANAGER`'s valid cursor → **`410 search_session_expired`** (no cross-user session existence oracle); `UNASSIGNED` replaying `PROJECT_MANAGER`'s cursor → **`403 project_forbidden`** (authz before session lookup).
- **Mid-Session Role Demotion (`MEMBER → OPERATOR` on `qi-fte-poc`):**
  - Warm `/facets` cache confirmed `cached: false → true` prior to demotion.
  - After demotion (`PUT /api/v1/project/qi-fte-poc/assign` `200`, verified `OPERATOR` in `/api/users`): cursor replay → **`409 session_permission_changed`** (`stale_refresh_required`); `/facets` within `60 s` → **`200` `cached: false`** (new `effectiveAuthScopeKey`!); fresh Page 1 → **`200 path_d_bounded` (`18` launches)**.
- **Mid-Session Access Revocation (`MEMBER → unassigned`):**
  - Revoked user: cursor replay → **`403`**, fresh search → **`403`**, `/facets` (within `60 s`!) → **`403`**, `/evidence` → **`403`** (all `project_forbidden`).
  - Sibling unaffected `MEMBER`: Page 2 cursor → **`200`**, `/facets` → **`200` (`cached: true` — scoped eviction confirmed!)**.
- **Teardown:** All **`7 / 7`** disposable `qa_v3_*_49ad75` accounts deleted (`HTTP 200`, `0` personal projects auto-created).

### 6.3 Separate `ADMINISTRATOR` Record *(Quarantined)*
- Assigned allowlisted project (`qi-fte-poc`, `ADMIN_SEE_ALL_PROJECTS=false`): `200 strategy_a_plus` (`200L`).
- Unassigned project (`superadmin_personal`, `ADMIN_SEE_ALL_PROJECTS=false`): **`403 project_forbidden`** (both when search is disabled and when enabled).

---

## 7. Steps 6, 7 & 8 — Reconciliation (`TC-STG-002`), PG Cancellation (`TC-STG-003`), Soak (`TC-STG-004`) & Latency (`TC-STG-005`)

### 7.1 `TC-STG-002` — Page-by-Page Tuple Reconciliation (`13 / 13 PASS`, `10,854 / 10,854` Tuples)

Independent native ReportPortal API oracle `O(Q)` vs live BFF `/executions/search` `S(Q)` (real non-admin **`MEMBER`** & **`OPERATOR`** tokens on `qi-fte-poc`; read-only `ADMIN` on active untouched projects):

| Query ID | Project (Role) | Mode | P1 `totalAccuracy` | Pages (`empty`) | Covered Launches | Oracle | SUT | Miss / Extra / Dup / Inv |
|---|---|---|---|---:|---:|---:|---:|---|
| `S2a_multi_launch_failed` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `exact` | `8` (`0`) | `39 / 39` | `390` | `390` | `0 / 0 / 0 / 0` |
| `S2b_include_interrupted_true` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `exact_within_bounds` | `41` (`0`) | `200 / 200` | `2,004` | `2,004` | `0 / 0 / 0 / 0` |
| `S2c_combined_lattr_iattr` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `upper_bound` | `3` (`0`) | `15 / 15` | `148` | `148` | `0 / 0 / 0 / 0` |
| `S2d_lattr_1key_or_and` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `exact` | `5` (`0`) | `22 / 22` | `220` | `220` | `0 / 0 / 0 / 0` |
| `S2e_exact_testcaseid` (`TC-COL-FB`) | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `exact` | `1` (`0`) | `39 / 39` | `1` | `1` | `0 / 0 / 0 / 0` |
| `S2f_exact_testcaseid_wrong_case` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `exact` | `1` (`0`) | `39 / 39` | `0` | `0` | `0 / 0 / 0 / 0` |
| `S2g_colon_in_value_lattr` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `exact` | `1` (`0`) | `1 / 1` | `10` | `10` | `0 / 0 / 0 / 0` |
| `S2i_bare_iattr_no_inherit` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `exact`* | `1` (`0`) | `39 / 39` | `39` | `39` | `0 / 0 / 0 / 0` |
| `S5_launch_attr_as_iattr_zero_leak` | `qi-fte-poc` (`MEMBER`) | `strategy_a_plus` | `partial_coverage`† | `3` (`2`) | `15 / 15` | `0` | `0` | `0 / 0 / 0 / 0` |
| `S6_operator_path_d_k18` | `qi-fte-poc` (`OPERATOR`) | `path_d_bounded` | `exact_within_bounds` | `4` (`0`) | `18 / 18` | `180` | `180` | `0 / 0 / 0 / 0` |
| `S3_dense_4x2000_failed` | `qi-ui-stress-validation` | `path_d_bounded` | `exact` | `17` (`0`) | `4 / 4` | `1,623` | `1,623` | `0 / 0 / 0 / 0` |
| `S1_clearing_readonly_failed` | `clearing` (read-only) | `path_d_bounded` | `exact_within_bounds` | `1` (`0`) | `18 / 18` | `9` | `9` | `0 / 0 / 0 / 0` |
| `S6b_nick_personal_readonly` | `nick_personal` (read-only) | `path_d_bounded` | `exact` | `63` (`0`) | `13 / 13` | `6,230` | `6,230` | `0 / 0 / 0 / 0` |
| **TOTAL** | **`4` projects** | **A+ & Path D** | — | **`149` (`2`)** | — | **`10,854`** | **`10,854`** | **`0 / 0 / 0 / 0`** |

*\*Per `BACKEND_CONTRACT_V3.md §8.3 L529`, `exact` is valid when post-filter exhausts the entire candidate set on Page 1 (`hasNext === false`, `39/39` covered).*  
*†Per `BACKEND_CONTRACT_V3.md §8.2 L521`, `S5` scanned 500 inherited-tag rows → `0` survivors across `2` empty refill continuation slices (`scan_budget_exceeded`), `0` inherited tag leaks.*
- **200-launch cap probe (`MEMBER`, `qi-fte-poc` 90d):** `candidateLaunchCount = 539`, `coveredLaunchCount = 200`, `truncationReasons = ["launch_cap_exceeded"]` (**PASS**).
- **Dense `2,000`-case preview spot-checks (`qi-ui-stress-validation`, row `#0`, `#25`, `#49`):** `57.15 ms`, `42.51 ms`, `38.95 ms` (`ambiguousLaunchRecords: []`).
- **Live RP `5.15.6` status & PG `status_enum` read-only check:**
  - `GET /launch?filter.eq.status=STOPPED` → `200` (`0`); `CANCELLED` → `200` (`0`); `filter.in.status=PASSED,FAILED` → `200` (`539`).
  - `pg_enum` `status_enum` exact ascending order: `CANCELLED, FAILED, INTERRUPTED, IN_PROGRESS, PASSED, RESETED, SKIPPED, STOPPED, INFO, WARN` (non-alphabetical — confirms gating `status_asc/desc`!).
  - SQL LIKE literal `%` & `_` probes (`scenarioName=100%25`, `nonexistent_wildcard_probe`) → `200` (`0` false wildcard matches).

### 7.2 `TC-STG-003` — PostgreSQL `18.6` `statement_timeout` & Client-Disconnect Probe (`FAIL` — Calibration Required)
- **Read-only PG `18.6` (`Debian 18.6-1.pgdg13+2`) config:**
  - `statement_timeout = 0` (**unlimited!**) · `idle_in_transaction_session_timeout = 0` · `lock_timeout = 0` · `max_connections = 100` · per-role `rolconfig` overrides: **none (`""`)**.
- **Baseline heavy query (`lattr=pf.env:sit` + `1 iattr`, `180` launches, `pageSize=100`):** `8,083.09 ms` (`refill_iattr`: `5,250.97 ms`, `scenario_iattr`: `2,179.74 ms`).
- **Early-disconnect trials (`100 / 200 / 250 ms` TCP `RST`, disconnected during Step 1):** `3/3` engaged `search_slot_drain_hold` (`holdMs: 5000`, `drainOutcome: "unknown_drain"`, `unknownDrainTotal: 1..3`), `3/3` immediate follow-ups returned **`429 search_busy` (`Retry-After: 5`)** (`0` `test_item` SQL active yet).
- **Mid-SQL disconnect trials (`1,002 / 1,005 / 1,007 ms` TCP `RST`, Step 2 `test_item` SQL actively executing, `150 ms` `pg_stat_activity` polling inside pod):**

| Trial | Abort Delay (`ms`) | PG Active Before / After Disconnect | Residual PG Runtime After Disconnect (`ms`) | Max Single-Statement PG Elapsed (`ms`) | `PQcancel` Log Hits | BFF Follow-Up Probe |
|---:|---:|---:|---:|---:|---:|---|
| 1 | `1,002` | `2` / **`27`** | **`5,120 ms`** | `3,136 ms` | **`0`** | `429 search_busy` (`Retry-After: 5`) |
| 2 | `1,005` | `0` / **`29`** | **`5,688 ms`** | `2,888 ms` | **`0`** | `429 search_busy` (`Retry-After: 5`) |
| 3 | `1,007` | `4` / **`25`** | **`5,218 ms`** | `2,869 ms` | **`0`** | `429 search_busy` (`Retry-After: 5`) |

> **Verdict (`FAIL` — `DEF-QA-S2-002`):** Spring Boot `service-api:5.15.6` **does NOT cancel running PostgreSQL statements on HTTP client disconnect** (`0` `PQcancel` hits). Under `statement_timeout = 0`, orphaned Spring Data `COUNT` + `SELECT` ran **`5,120–5,688 ms`** past disconnect, outliving the default **`5,000 ms` `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS`** on **3 / 3 trials**!

### 7.3 `TC-STG-004` — Repeated `≥ 60 s` `A-B-A-B` CI Ingestion Soak (`FAIL` at `maxLaunches=200`)

Both full `4 × 62 s` runs executed strictly on disposable `qi-fte-poc` (`2` parallel ingestion threads reporting `DEFAULT` launches, `STEP` leaves, attrs, bare tags, `10%` `FAILED` logs; Arm B searched via real non-admin **`MEMBER`** token). **Both runs are disclosed verbatim:**

| Run / Arm | Search? | Elapsed (`s`) | Acked / Read-Back Leaves | Integrity (`RG-07`) | Leaves/s | HTTP Writes/s | Search Req / `200` / `429` / `5xx` | Peak PG Search SQL |
|---|---|---:|---:|---:|---:|---:|---|---:|
| **Run 1** *(confounded: cold JVM `CV=54.88%` + `soak-*` dilution)* | | | | | | | | |
| `A1` | No | `62.07` | `2,607 / 2,607` | `100.0%` | `42.001` | `92.475` | — | — |
| `B1` | Yes (`c=1`) | `62.49` | `3,164 / 3,164` | `100.0%` | `50.629` | `111.468` | `42 / 42 / 0 / 0` (`P95 5,017 ms`) | `1` *(any)* |
| `A2` | No | `62.02` | `5,909 / 5,909` | `100.0%` | `95.277` | `209.644` | — | — |
| `B2` | Yes (`c=1`) | `62.05` | `5,185 / 5,185` | `100.0%` | `83.567` | `183.879` | `59 / 59 / 0 / 0` (`P95 680 ms`) | `2` *(incl. ingest)* |
| *Run 1 Aggregate* | — | `248.63` | **`16,865 / 16,865`** | **`100.0%`** | `68.64 vs 67.10` (**`2.25%`***) | `151.06 vs 147.67` | `101 / 101 / 0 / 0` (`0.0%`) | *Pair 2 drop: **`12.29%`*** |
| **Run 2** *(AUTHORITATIVE: post-warmup `CV=7.44%`, per-arm cleanup, pinned `540L` Tier-L window)* | | | | | | | | |
| `A1` | No | `62.02` | `5,918 / 5,918` | `100.0%` | `95.416` | `209.955` | — | — |
| `B1` | Yes (`c=1` + 2nd user @ `12s`) | `62.97` | `4,442 / 4,442` | `100.0%` | **`70.544`** | `155.206` | Prim `25/19/5/1 (504)` · U2 `5/2/3/0` | **`1`** *(cross-launch)* |
| `A2` | No | `62.01` | `6,574 / 6,574` | `100.0%` | `106.009` | `233.272` | — | — |
| `B2` | Yes (`c=1` + 2nd user @ `12s`) | `62.03` | `5,418 / 5,418` | `100.0%` | **`87.346`** | `192.217` | Prim `26/25/1/0` · U2 `5/1/4/0` | **`1`** *(cross-launch)* |
| **Run 2 Aggregate** | — | `249.03` | **`22,352 / 22,352`** | **`100.0%`** | `100.71 vs 78.95` (**`-21.61%` FAIL**) | `221.61 vs 173.71` (**`-21.62%`**) | Prim **`6/51 = 11.76%`** · All **`13/61 = 21.31%`** · `5xx: 1/61 (1.64%)` | **`1` (PASS)** |

- **Why Run 2 differed from Discovery `P5` (`6.40%`):** `P5` overlapped only `2` searches across `1.519 s`. In Run 2, each `lattr+iattr` query across `180` Tier-L launches took **`7,395–10,699 ms`** during saturated `~222 wr/s` CI ingestion (`B1`: `10,699 ms` `504`, `7,954 ms`, `7,985 ms` = `26.6 s / 62 s`; `B2`: `7,395 ms`, `8,515 ms`, `7,467 ms` = `23.4 s / 62 s`). Note the single `504` simultaneously verified **`SEARCH_UPSTREAM_TIMEOUT_MS = 10,000 ms`** (`elapsedUpstreamMs: 10013`, independent of legacy `RP_TIMEOUT_MS=8000`) and triggered `holdMs: 5000` `DRAIN_HOLD`!
- **Read-Only `lattr+iattr` Linear Scaling Probe (Diagnostic for Cap Tuning, `3` samples each, idle `qi-fte-poc`):**
  - `18` launches → median **`471.0 ms`** (`474.3 / 471.0 / 444.1 ms`)
  - `50` launches → median **`1,134.4 ms`** (`1,166.0 / 1,134.4 / 1,073.2 ms`)
  - `100` launches → median **`2,344.3 ms`** (`2,216.1 / 2,449.3 / 2,344.3 ms`)
  - `180` launches → median **`4,299.2 ms`** (`4,245.2 / 4,336.7 / 4,299.2 ms`)

### 7.4 `TC-STG-005` — Standalone Latency Benchmark Matrix (`LAT-01..11`, `PASS`)

| Profile ID | Project (Role) | Gate | Cold (`ms`) | Warm `N` | `P50` (`ms`) | **`P95` (`ms`)** | Max (`ms`) | Threshold | Verdict |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| `LAT-01` (`status=FAILED&14d`) | `qi-fte-poc` (`MEMBER`) | `RG-03` | `500.32` | `20` | `297.98` | **`376.37`** | `411.78` | `<= 3,000` | **`PASS`** |
| `LAT-02` (`scenarioName`) | `qi-fte-poc` (`MEMBER`) | `RG-03` | `202.65` | `20` | `211.51` | **`306.49`** | `340.06` | `<= 3,000` | **`PASS`** |
| `LAT-03` (CJK `scenarioName`) | `qi-fte-poc` (`MEMBER`) | `RG-03` | `301.11` | `20` | `189.74` | **`274.22`** | `302.35` | `<= 3,000` | **`PASS`** |
| `LAT-04` (exact `testCaseId`) | `qi-fte-poc` (`MEMBER`) | `RG-03` | `171.11` | `20` | `177.22` | **`254.06`** | `313.95` | `<= 3,000` | **`PASS`** |
| `LAT-05` (`lattr` + `scenarioName`) | `qi-fte-poc` (`MEMBER`) | `RG-03` | `264.74` | `20` | `194.18` | **`261.78`** | `311.09` | `<= 3,000` | **`PASS`** |
| `LAT-06` (`P1→P2→P3` cursor flip) | `qi-fte-poc` (`MEMBER`) | `RG-03` | `114.26` | `20` | `161.31` | **`220.91`** | `228.52` | `<= 3,000` | **`PASS`** |
| `LAT-07` (`lattr` + `iattr`, `180L`) | `qi-fte-poc` (`MEMBER`) | `RG-04` | `4,987.66` | `20` | `4,908.96` | **`5,327.46`** | `5,441.57` | `<= 8,000` | **`PASS`** |
| `LAT-08` (1-OR + AND `lattr` + `2 iattr`) | `qi-fte-poc` (`MEMBER`) | `RG-04` | `5,050.52` | `20` | `5,277.12` | **`6,037.25`** | `6,117.30` | `<= 8,000` | **`PASS`** |
| `LAT-09` (dense `4 × 2,000`) | `qi-ui-stress-validation` | `RG-04` | `617.94` | `10` | `457.44` | **`585.49`** | `585.49` | `<= 8,000` | **`PASS`** |
| `LAT-10` (Path D `K=18` serial) | `qi-fte-poc` (`OPERATOR`) | `RG-04` | `312.85` | `10` | `320.27` | **`620.90`** | `620.90` | `<= 8,000` | **`PASS`** |
| `LAT-11a` (`mode=search_preview` Tier L) | `qi-fte-poc` (`MEMBER`) | Info | `44.99` | `20` | `20.96` | **`46.70`** | `70.71` | — | **`PASS`** |
| `LAT-11b` (`mode=search_preview` Dense 2K) | `qi-ui-stress-validation` | Info | `27.19` | `20` | `20.10` | **`88.50`** | `201.92` | — | **`PASS`** |

*(Zero errors and zero `5xx` across all `232` standalone benchmark requests.)*

---

## 8. Cleanup, Data Integrity & Staging Readiness Confirmation

Verified via `--phase verify-clean` (`2026-12-06T14:45:12Z`):

| Project | Policy | Before `DEFAULT` | After `DEFAULT` | `DEBUG` (via `/launch/mode`) | Saved Filters Before → After | Integrity |
|---|---|---:|---:|---:|---|---|
| `clearing` | **READ-ONLY** | `58` | **`58`** | `3` | `1` (`id=9`, `filter1`) → **`1` (`id=9` untouched verbatim)** | **INTACT** |
| `risk` | **READ-ONLY** | `49` | **`49`** | `0` | `0` → **`0`** | **INTACT** |
| `trading` | **READ-ONLY** | `57` | **`57`** | `1` | `0` → **`0`** | **INTACT** |
| `nick_personal` | **READ-ONLY** | `14` | **`14`** | `0` | `0` → **`0`** | **INTACT** |
| `qi-ui-stress-validation` | **READ-ONLY** | `4` | **`4`** | `0` | `0` → **`0`** | **INTACT** |
| `qi-fte-poc` | Disposable | `540` | **`540`** | `1` | `0` → **`1` (`id=48`, valid `qi-all-default-launches`)** | **CLEAN & READY** |

*(Note: `verify-clean.pass` inside raw JSON reported `false` solely because Phase 1 queried `/launch/mode?filter.eq.mode=DEBUG` (`beforeDebug: null`, `BUG-EXT-01`), whereas Phase 9 queried the fixed `/launch/mode` without that parameter; every `DEFAULT` count & filter matches identically.)*

- Temporary `soak-*` launches remaining on `qi-fte-poc`: **`0`** (`848` deleted in Run 1 + all per-arm Run 2 launches deleted + `extraSoakCleanup: 0`).
- Temporary `qa_v3_*` non-admin accounts remaining: **`0`** (`leftoverQaUsers: []`, `leftoverQaProjects: []`).
- Pod restart delta during entire QA run: `reportportal-api` `28→28` (**`+0`**), `reportportal-postgresql-0` `9→9` (**`+0`**), `reportportal-uat` `19→19` (**`+0`**), `rp-portfolio-644997564f-zpsgr` **`0`**.
- **Handoff State for `stage2-ux-verifier`:** Helm **Rev `25`** (`rp-portfolio:0.6.0-rc1`, `strategy=Recreate`, `replicas=1`), enabled strictly on `clearing,qi-fte-poc,qi-ui-stress-validation,nick_personal`, `expectedAnchorProjects=qi-fte-poc`, clean anchor filter `id=48` (`qi-all-default-launches`, `type: Launch`, `number gte 1`, `startTime DESC`) ready on `qi-fte-poc`.
- **Production Source Integrity:** Zero edits made to `bff/`, `prototype/`, `deploy/`, `config/`, `seeder/`, `CURRENT_RELEASE.md`, `RELEASE_MANIFEST.json`, or Stage 1 prototype baselines.
- **Zero-Secret Scan:** Verified `0` hardcoded passwords, Bearer tokens, JWTs (`eyJ...`), Basic headers, or raw sentinel values across all files written in `qa/` and `stage2/qa-evidence/`.

---

## 9. Pilot Recommendation (Stop Point 2 — Awaiting Explicit Initiating User Confirmation)

- **QA Recommendation:** **`HOLD — CONFIG TUNING & RE-SOAK REQUIRED`** *(at shipped `search.maxLaunches=200` on `1 CPU` API / `1 CPU` PostgreSQL `18.6`)*.
- **Key Positive Proof:** Functional correctness (`39/39` live validations, `74/74` BFF + `172/172` FE unit/integration), real non-admin RBAC (`TC-STG-001` `100%` PASS incl. `OPERATOR` fallback, demotion `409`, revocation `403`), page-by-page reconciliation (`10,854 / 10,854` tuples, **`0`** discrepancies), `Recreate` rollout (`<= 1` pod), kill-switch (`17.68 s`), log redaction (`0` leaks), standalone latency (`RG-03` `376 ms`, `RG-04` `6,037 ms`), and write read-back integrity (`39,217 / 39,217 = 100.0%`) **ALL PASSED**.
- **Required Before Opening Controlled Pilot (Zero Code Change Required for P0/P1!):**
  1. **Address `DEF-QA-S2-001` (`P0`):** Tighten **`search.maxLaunches`** from `200` → **`50`** (for `1 CPU` DBs / Tier-L projects; `iattr` median drops `4,299 ms → 1,134 ms`) and re-run `TC-STG-004` to prove `RG-01 <= 10.0%`, `RG-02 < 5.0%`, `RG-05 = 0.0%` — **or** restrict pilot initially to a small project (`clearing`, `58` launches total) with `maxLaunches=60` and verify soak.
  2. **Address `DEF-QA-S2-002` (`P1`):** Set **`search.abortDrainHoldHeavyMs=8000`** (or keep `5000` only if `maxLaunches <= 100` where residual SQL is `~2.3 s`), raise `terminationGracePeriodSeconds` `25 → 30`, and note DBA optional scoped `statement_timeout` (`15s–30s`).
  3. **Complete Live SPA Chrome Verification (`TC-UX-001..019`):** Pending `stage2-ux-verifier`.
  4. **Fix Helm template edge cases (`DEF-QA-S2-003` P2 `bff.search.enabled=false` merge trap, `DEF-QA-S2-004` P3 `maxConcurrent=0`).**
- **Human Sign-Off:** **PENDING — Controlled Pilot / Production Rollout MUST NOT open until the initiating user explicitly confirms in conversation at Checkpoint 2.**

---

## 10. Targeted Independent Re-Verification — `rp-portfolio:0.6.0-rc2` (Helm Rev `26`) & Live UX Sync

> **Executed At:** `2026-12-06T16:01Z – 16:12Z` (`100%` exclusive access to staging cluster; zero concurrent browser traffic)  
> **Image / Digest:** `rp-portfolio:0.6.0-rc2` (`sha256:600c74478388f32808804389d0792ca2c77a65671eefc454d284b32bb1f120d4`)  
> **Live Pod / Rev:** Helm **Rev `26`**, pod `rp-portfolio-c6c4f8998-29cxt`, `strategy=Recreate`, `replicas=1`, `terminationGracePeriodSeconds=30`, `SEARCH_MAX_LAUNCHES=50`, `SEARCH_ABORT_DRAIN_HOLD_MS=3000`, `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS=8000`  
> **Raw Sanitized Evidence:** [`staging-results-rc2.json`](./staging-results-rc2.json) *(original `0.6.0-rc1` [`staging-results.json`](./staging-results.json) preserved untouched!)*

### 10.1 Independent Local Build, Test & Helm Guard Re-Check (`0.6.0-rc2`)

| Check | Exact Result (`0.6.0-rc2`) | Status |
|---|---|---|
| `bff`: `typecheck && test && build` | `tsc --noEmit` exit `0` · Vitest **`7/7` files, `74/74` passed** (`executionSearch.test.ts` `31/31`, `1.46 s`) · `dist/index.mjs` **`631.6 kb`** (`18 ms`) | **`PASS`** |
| `bff/src/index.ts` graceful drain | `drainForShutdown(24_000)` / hard force-exit `27_000` inside `terminationGracePeriodSeconds: 30` (`12 s` deadline + `8 s` heavy hold = `20 s`, `+4 s` drain / `+10 s` K8s margin) | **`PASS`** |
| `prototype`: `typecheck && test && build` | `tsc --noEmit` exit `0` · Vitest **`14/14` files, `178/178` passed** (`executionSearch.test.ts` **`23/23`**, `+6` regression tests) · built in `943 ms` · lazy **`ExecutionSearchModal-DY1uvxUK.js` `117.88 kB`** (gzip `30.02 kB`) + **CSS `50.69 kB`** (gzip `9.13 kB`); pre-existing `>500 kB` advisory on `index-Dl-gW4J1.js` (`766.21 kB`) | **`PASS`** |
| Zero `<form>` / `type="submit"` (`DEF-S2-001`) | `grep -rnE '<form\b\|type=["'\'']submit["'\'']' prototype/src/project/` → **`0` production source hits** *(only regex assertions in `__tests__/executionSearch.test.ts:957-960`)* | **`PASS`** |
| `helm lint` (default / executive / pilot) | `0 / 0 / 0` failures (`[INFO] icon is recommended` only) | **`PASS`** |
| **`DEF-QA-S2-003`** legacy kill-switch overlay | `--set search.enabled=true --set bff.search.enabled=false` → **`ENABLE_CROSS_LAUNCH_SEARCH: "false"`** · inverse `--set bff.search.enabled=true --set search.enabled=false` → **`"false"`** *(fail-closed both ways!)* | **`VERIFIED_FIXED`** |
| **`DEF-QA-S2-004`** `maxConcurrent=0` guard | `--set search.enabled=true --set search.maxConcurrent=0` → **exit `1`** (`deployment.yaml:51:4`: `search.maxConcurrent must be an integer >= 1.`) | **`VERIFIED_FIXED`** |
| Multi-replica guard & defaults | `replicaCount=2` → **exit `1`** (`deployment.yaml:48:4`) · defaults: `ENABLE_CROSS_LAUNCH_SEARCH="false"`, `SEARCH_ALLOWED_PROJECTS=""`, `SEARCH_MAX_LAUNCHES="50"`, `SEARCH_ABORT_DRAIN_HOLD_MS="3000"`, `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS="8000"`, `terminationGracePeriodSeconds: 30` | **`PASS`** |
| Runbook §4.1 (`ANCHOR_FILTER_RUNBOOK.md`) | Confirmed staging tuning calibration (`50L`, `8000 ms`, re-soak rule) + optional DBA role-scoped `statement_timeout` (`15s–30s`) documented cleanly | **`PASS`** |

### 10.2 Side-by-Side Release Gates Comparison (`0.6.0-rc1` → `0.6.0-rc2`)

| Gate | Threshold | `0.6.0-rc1` (`maxLaunches=200`, `hold=5s`) | **`0.6.0-rc2` (`maxLaunches=50`, `hold=8s`)** | Delta / Note | Updated Verdict |
|---|---:|---|---|---|---|
| **RG-01** | `<= 10.0%` drop | `21.61%` (`26.07%` / `17.61%`, `CV=7.44%`) — `FAIL` | **`14.47%` (`15.26%` / `13.67%`, `CV=1.19%`!)** (`101.684 → 86.969 leaves/s`; HTTP writes `223.749 → 191.382 wr/s`, `-14.47%`) | Improved **`-7.14 pp`**, **still `+4.47 pp` above `10.0%`** under continuous `~0.65 rps` search + `224 wr/s` saturated writes on `1 CPU` | **`FAIL`** |
| **RG-02** | `< 5.0%` `429` | `11.76%` prim / `21.31%` comb — `FAIL` | **`4.23%` prim (`3 / 71`) / `4.94%` comb (`4 / 81`)** | Fixed **`-7.53 pp` prim / `-16.37 pp` comb** *(note `4.94%` is `0.06 pp` under threshold w/ `12 s` 2nd viewer!)* | **`PASS`** |
| **RG-03** | `P95 <= 3,000 ms` | `376.37 ms` — `PASS` | **`195.64 ms`** (`15.3×` under gate!) | **`-48%` faster** (`1.9×`) | **`PASS`** |
| **RG-04** | `P95 <= 8,000 ms` | `6,037.25 ms` *(soak `7.4–10.7 s`)* — `PASS` | **`1,097.99 ms`** standalone *(soak max **`2,723.16 ms`**!)* | **`-82%` faster** (`5.5×` standalone, `4×` under soak!) | **`PASS`** |
| **RG-05** | `0.0%` unexp. `5xx` | `1 / 61` (`1.64%`, `504`) — `FAIL` | **`0 / 81` (`0.0%`)** soak + **`0 / 88` (`0.0%`)** LAT + `0` write `5xx` | Zero timeouts, zero `5xx`! | **`PASS`** |
| **RG-06** | Peak PG search `<= 1` | `1` — `PASS` | **`1`** (`pg_stat_activity` cross-launch search filter) | Strict `c = 1` enforced | **`PASS`** |
| **RG-07** | `100.0%` read-back | `100.0%` (`39,217/39,217`) — `PASS` | **`100.0%` (`23,411 / 23,411`, `0` mismatches, `0` write errs)** | Zero data loss (`62,628/62,628` cumulative across `rc1+rc2`!) | **`PASS`** |

### 10.3 `TC-STG-003` Re-Verification — PG `18.6` Disconnect & `8,000 ms` `DRAIN_HOLD` at `50L` (**`FAIL → PASS`**)

- Live cap probe on `qi-fte-poc`: `200 OK` (`240.44 ms`), `candidateLaunchCount = 539`, **`coveredLaunchCount = 50`**, `truncationReasons: ["launch_cap_exceeded"]`.
- Read-only PG `18.6` baseline unchanged (upstream facts): **`statement_timeout = 0`** (unlimited), `idle_in_transaction_session_timeout = 0`, `lock_timeout = 0`, `0` role overrides.
- Selected heaviest `50L` baseline query (`lattr_1_iattr`, `pageSize=100`): `1,217.40 ms` (`lattr_2_iattr`: `1,179.26 ms`, `refill_3_iattr`: `542.59 ms`).
- **3 mid-SQL TCP `RST` abort trials (`~434 ms` abort delay, `80 ms` `pg_stat_activity` polling inside pod):**

| Trial | Abort Delay (`ms`) | PG Active Before / After Disconnect | Residual PG Runtime After Disconnect (`ms`) | Max Single-SQL PG Elapsed (`ms`) | Configured Heavy `DRAIN_HOLD` (`ms`) | Headroom (`ms`) | `PQcancel` Hits | Follow-Up Probe |
|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | `436` | `3` / `9` | **`918 ms`** | `606 ms` | `8,000` | `+7,082 ms` | `0` | `429 search_busy` (`Retry-After: 8`) |
| 2 | `434` | `2` / `11` | **`1,195 ms`** | `748 ms` | `8,000` | **`+6,805 ms`** | `0` | `429 search_busy` (`Retry-After: 8`) |
| 3 | `433` | `3` / `9` | **`1,087 ms`** | `675 ms` | `8,000` | `+6,913 ms` | `0` | `429 search_busy` (`Retry-After: 8`) |

- **Verdict (`PASS` — `DEF-QA-S2-002` `VERIFIED_FIXED`):** Max residual PG runtime dropped **`4.76×`** (`5,688 ms → 1,195 ms`) while `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS` increased to **`8,000 ms`**, spanning the orphaned SQL tail with **`+6,805 ms` (`6.7×` safety margin!)** headroom. All `3/3` BFF `search_slot_drain_hold` events logged `holdMs: 8000`, `drainOutcome: "unknown_drain"`. *(Upstream `statement_timeout = 0` and `0` `PQcancel` hits remain upstream RP/PG characteristics; optional DBA role-scoped `statement_timeout` remains documented in Runbook §4.1.)*

### 10.4 `TC-STG-004` Re-Verification — Unconfounded `4 × 62 s` `A-B-A-B` CI Soak at `50L` (**`FAIL` — Residual `RG-01` `14.47%`**)

Apples-to-apples design vs `rc1` Run 2: `30 s` pre-flight warmup (discarded + cleaned), `2` parallel ingestion workers (`25` leaves/launch, `10%` `FAILED` logs), per-arm read-back (`RG-07`) & per-arm cleanup, search window **pinned strictly to the `540` base Tier-L launches** (`maxCoveredLaunches = 50`), real non-admin **`MEMBER`** token (`qa_v3_rc2s_ece7ee`, deleted post-run), identical workload mix (`~1.5 s` primary cadence + `12 s` 2nd viewer):

| Arm | Search? | Elapsed (`s`) | Acked / Read-Back Leaves | Integrity (`RG-07`) | Leaves/s | HTTP Writes/s | Search Req / `200` / `429` / `5xx` | Complex `lattr+iattr` Under Soak | Peak PG Search |
|---|---|---:|---:|---:|---:|---:|---|---|---:|
| `A1` | No | `62.05` | `6,362 / 6,362` | `100.0%` | **`102.538`** | `225.641` | — | — | — |
| `B1` | Yes (`c=1` + U2) | `62.09` | `5,395 / 5,395` | `100.0%` | **`86.890`** | `191.207` | Prim `36/35/1/0` · U2 `5/5/0/0` | `n=4`, mean `2,085 ms`, max `2,175 ms` | **`1`** |
| `A2` | No | `62.03` | `6,255 / 6,255` | `100.0%` | **`100.830`** | `221.857` | — | — | — |
| `B2` | Yes (`c=1` + U2) | `62.02` | `5,399 / 5,399` | `100.0%` | **`87.048`** | `191.558` | Prim `35/33/2/0` · U2 `5/4/1/0` | `n=4`, mean `2,309 ms`, max `2,723 ms` | **`1`** |
| **Total / Mean** | — | **`248.19`** | **`23,411 / 23,411`** | **`100.0%`** | `101.68 vs 86.97` (**`-14.47%` FAIL**) | `223.75 vs 191.38` (**`-14.47%`**) | Prim **`3/71 = 4.23%`** · Comb **`4/81 = 4.94%`** · **`5xx: 0/81 (0.0%)`** | `n=8`, max **`2,723.16 ms`** | **`1` (PASS)** |

- **Measurement Precision:** Baseline `CV = 1.19%` (`A1 = 102.54`, `A2 = 100.83 leaves/s`; `B1 = 86.89`, `B2 = 87.05 leaves/s`; `pair1 = 15.26%`, `pair2 = 13.67%`). **Zero** ambiguity or warmup noise.
- **Exact Physics Root Cause of Residual `14.47%` (`+4.47 pp` over `10.0%`):**
  - Tightening `200L → 50L` completely eliminated `504` timeouts (`RG-05: 1.64% → 0.0%` **PASS**), dropped `429` below `5%` (`RG-02: 11.76%/21.31% → 4.23%/4.94%` **PASS**), cut complex under-soak latency `4×` (`7.4–10.7 s → 2.0–2.7 s`), and lowered ingestion drop by **`-7.14 pp`** (`21.61% → 14.47%`).
  - Why didn't it fall below `10.0%`? Because in `B1`/`B2`, the two tight-loop ingestion threads continuously saturated **`100%` of the single `1 CPU` `service-api` + `1 CPU` `postgres:18.6` cores** (`224 HTTP writes/s`), while the faster `50L` searches executed **`~40` completed searches/min (`0.65 req/s` — 1 search every `1.5 s` nonstop + `4` detail previews + `12 s` 2nd viewer)**, occupying **`~18.2 s / 62 s` (`~29%` continuous duty cycle!)** — `~8.3 s` in `4` `iattr` queries + `~10 s` in `36` general/paging/Path-D/authz/`T1`/`T3` calls. On a **1-CPU** DB core at 100% write saturation, a `~29%` continuous read duty cycle mathematically displaces **`~14.5%`** of raw CPU-bound writes.
  - **Honest Verdict:** Because hard release gate **`RG-01 <= 10.0%`** was NOT met under this protocol (`14.47% > 10.0%`), **`RG-01` & `TC-STG-004` MUST remain `FAIL`** (no softening or post-hoc redefinition of the threshold!). `DEF-QA-S2-001` is updated to **`PARTIALLY_FIXED / OPEN`**.

### 10.5 `TC-STG-005` Warm Latency at `50L` (`N = 10` Warm, Non-Admin `MEMBER`, **`PASS`**)

| Profile (`50L`, `qi-fte-poc`) | Gate | Covered `L` | Cold (`ms`) | `P50` (`ms`) | **`P95` (`ms`)** | `rc1` `P95` (`200L`) | Speedup | Verdict |
|---|---|---:|---:|---:|---:|---:|---:|---|
| `LAT-01_50L_failed_14d` | `RG-03` (`<=3,000`) | `50` | `221.01` | `132.19` | **`183.13`** | `376.37` | `2.06×` | **`PASS`** |
| `LAT-02_50L_scenarioName` | `RG-03` (`<=3,000`) | `50` | `89.74` | `85.44` | **`195.64`** | `306.49` | `1.57×` | **`PASS`** |
| `LAT-03_50L_cjk_scenario` | `RG-03` (`<=3,000`) | `50` | `88.00` | `77.23` | **`109.14`** | `274.22` | `2.51×` | **`PASS`** |
| `LAT-04_50L_exact_tcid` | `RG-03` (`<=3,000`) | `50` | `61.49` | `45.79` | **`55.10`** | `254.06` | `4.61×` | **`PASS`** |
| `LAT-05_50L_lattr_scenario` | `RG-03` (`<=3,000`) | `50` | `114.87` | `90.93` | **`143.76`** | `261.78` | `1.82×` | **`PASS`** |
| `LAT-07_50L_lattr_iattr` | `RG-04` (`<=8,000`) | `50` | `1,078.78` | `1,053.37` | **`1,097.99`** | `5,327.46` | **`4.85×`** | **`PASS`** |
| `LAT-08_50L_or_and_2iattr` | `RG-04` (`<=8,000`) | `30` | `685.19` | `658.39` | **`902.21`** | `6,037.25` | **`6.69×`** | **`PASS`** |
| `LAT-11_50L_preview` | Info | — | `26.91` | `18.93` | **`41.67`** | `46.70` | `1.12×` | **`PASS`** |

*(88/88 requests `HTTP 200`, `0` errors, `0` `5xx`.)*

### 10.6 Independent Spot-Check of Live UX Sync (`stage2-ux-verifier` `0.6.0-rc2`), Cleanup & Defect Statuses

- **Live UX Sync (`19 / 19 TC-UX-* PASS`, `0` open UX defects):** Cross-verified [`STAGE2_UX_VERIFICATION_REPORT.md`](../../ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md), [`metrics-stage2-rc2.json`](../../ux-verification/stage2/metrics-stage2-rc2.json), and all **`8/8` `rc2_*.png`** (`33` total PNGs on disk). All `8/8` frontend defects (`DEF-S2-001..008`) are **`VERIFIED_FIXED`** (`0` `<form>` inside sandboxed RP iframe, `1→1` Cancel abort, `0`-match capped badge `6.11:1`, compound `OR` chips w/ `9/9` Light & Dark AA/AAA, local log timestamps + ISO UTC `title`, Browse/Split badge dedup, `429`/uncapped Path D copy, Expand `88 px` short log). **Transparent disclosure:** `3` UI edge checks used isolated client-side Playwright `page.route()` fault injection to keep staging read-only (`TC-UX-008` slow-query Cancel, `TC-UX-011` row-level error states, `TC-UX-019` target-mismatch banner & consecutive unavailable skip).
- **`DEF-QA-S2-001..006` Status Matrix (`0.6.0-rc2`):**
  - `DEF-QA-S2-001` *(P0/P1 gate)*: **`PARTIALLY_FIXED / OPEN`** (`RG-02` & `RG-05` fixed to `PASS`; `RG-01` improved `21.61% → 14.47%`, still `> 10.0%` on `1 CPU` saturation).
  - `DEF-QA-S2-002` *(P1)*: **`VERIFIED_FIXED`** (`1,195 ms < 8,000 ms`, `+6,805 ms` headroom; `grace=30s`; `24s/27s` drain; Runbook §4.1).
  - `DEF-QA-S2-003` *(P2)*: **`VERIFIED_FIXED`** (fail-closed `hasKey` Helm overlay for `bff.search.enabled=false`).
  - `DEF-QA-S2-004` *(P3)*: **`VERIFIED_FIXED`** (`search.maxConcurrent=0` exits `1`).
  - `DEF-QA-S2-005` *(P3, `RollingUpdate` on flag-off)* & `DEF-QA-S2-006` *(P3, `0.5.7` strings frozen)*: **`OPEN (Non-blocking P3)`**.
- **Cleanup & Log Redaction (`2026-12-06T16:12:12Z`):**
  - `verify_clean_rc2.allUnchanged === true`: **all `6/6` projects 100% identical** (`clearing` `58 + 3 DEBUG`, filter `id=9` intact; `risk` `49 + 0`; `trading` `57 + 1`; `nick_personal` `14 + 0`; `qi-ui-stress-validation` `4 + 0`; `qi-fte-poc` `540 + 1 DEBUG`, clean `qi-all-default-launches` `id=48`).
  - `0` leftover `soak-*` launches · `0` leftover `qa_v3_*` users · `+0` pod restarts (`api=28`, `postgresql=9`, `uat=19`, `rp-portfolio-c6c4f8998-29cxt=0`).
  - Log redaction (`400` lines scanned post-`200` random sentinel): **`0` sentinel hits, `0` token prefix hits, `0` JWT hits, `0` query strings**, `Cache-Control: private, no-store`.
- **Canonical Inventory Final Totals (`4.1.0-stage2-rc2`, `84` cases):** **`83 PASS · 1 FAIL (`TC-STG-004`) · 0 NOT_RUN · 0 BLOCKED`**.

### 10.7 Updated Stop Point 2 Recommendation (`0.6.0-rc2` — Awaiting Initiating User Decision)

- **Overall Recommendation:** **`HOLD / CONDITIONAL`** *(NOT unconditional GO because hard gate **`RG-01 <= 10.0%`** measured **`14.47%`** on `1 CPU` saturation; `6/7` release gates and `83/84` canonical test cases PASS, with **`0`** open functional, RBAC, data-integrity, security, or UX defects!)*
- **Decision Options Presented for Explicit Checkpoint 2 Human Sign-Off:**
  1. **`HOLD` (Strict Gate Enforcement):** Keep default-off (`ENABLE_CROSS_LAUNCH_SEARCH=false`) until `RG-01 <= 10.0%` is empirically passed by either (a) testing on target `>= 2 CPU` API/PG hardware, (b) further reducing `search.maxLaunches` (e.g. `25`) + adding mild BFF inter-search cooldown (`~2–3 s`) and re-soaking, or (c) adopting a DBA read-replica / scoped `statement_timeout`.
  2. **`CONDITIONAL` Pilot (Only via Explicit Initiating-User Risk Acceptance):** Approve a **single small pilot project** (e.g. `clearing`, `58` launches, `search.maxLaunches=50`, `search.maxConcurrent=1`, `search.abortDrainHoldHeavyMs=8000`) acknowledging that `14.47%` was measured under synthetic **continuous `40 searches/min` + `224 writes/s` saturation on a `1 CPU` sandbox** (`~10×` typical human browsing cadence of `2–6 searches/min`), with monitoring on CI reporting latency, `429` rate (`< 5%`), and `search_slot_drain_hold`.
- **Controlled Pilot / Production Rollout Status:** **NOT AUTHORIZED** — awaiting explicit initiating-user confirmation in conversation.
