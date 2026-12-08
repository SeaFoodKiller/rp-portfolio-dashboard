# Stage 2 Isolated Staging Release Evidence Plan — V3 Cross-Launch Search MVP

> **Document ID:** `QI-FTE-V3-QA-STG-003` · **Version:** `3.0.0-draft`  
> **Owner:** Independent Tester / QA Agent *(ReportPortal Quality Intelligence)*  
> **Execution Status:** **`LOCKED / BLOCKED` (Stage 1 — Stop Point 1 Only).**  
> **Unlock Condition:** Execute **ONLY AFTER** (1) the initiating user explicitly confirms V3 in conversation at **Stop Point 1**, AND (2) Developer finishes Stage 2 production implementation and deploys to the authorized isolated staging cluster.  
> **Release Gate Target:** Feeds **Stop Point 2** human confirmation prior to opening any controlled pilot project (`REPORTPORTAL_V3_AGENT_HANDOFF.md` lines 8, 101–107).  
> **Security Rule:** **ZERO** real credentials, passwords, API keys, Bearer JWTs, raw sensitive query strings, or production customer data may ever be committed into scripts, logs, or archived evidence files.

---

## 1. Isolated Staging Environment Baseline & Safety Boundaries

Reference baseline confirmed read-only (`BASELINE_CHECK.md`, `2026-12-05`):

| Component | Baseline Version / Pod | Observed Resource Limit / Config | Pre-Run Check Required in Stage 2 |
|---|---|---|---|
| Cluster / Ingress | `kind-rp2607` (`http://rp-2607.localhost:18080`, Traefik `v3.7.14`) | `120 s` read/write/idle timeouts; `--accesslog` off. *(Note: pre-existing `rp-traefik` Helm rev `1` shows `status: failed` since `2026-10-31` while pod runs & serves HTTP `200` — leave untouched.)* | Confirm `GET /api/info` and `GET /portfolio/healthz` return HTTP `200`. |
| ReportPortal API | `reportportal/service-api:5.15.6` (`rc/5.15.6-5a23b218…`) | **`1 CPU`, `2 GiB` RAM**; `RP_REQUESTLOGGING=false` | Record exact running image tag/digest & restart count (`0` before run). |
| ReportPortal Auth (`uat`) | `reportportal/service-authorization:5.15.2` | Default | Confirm token issuance works for non-admin test accounts. |
| ReportPortal UI | `reportportal/service-ui:5.15.6` | Default | Verify same-origin mounting under `/portfolio`. |
| PostgreSQL | `docker.io/postgres:18.6` (`reportportal-postgresql-0`) | **`1 CPU`, `1 GiB` RAM**; `max_connections=100`; `statement_timeout` unset (`0` = unlimited!) | Record `SHOW statement_timeout;` and restart count (`0` before run). |
| Portfolio BFF / SPA | Target Stage 2 build (upgraded from `0.5.7`, Helm chart `0.2.1` rev `18`) | req `50m`/`96Mi`, lim `250m`/`256Mi`; `replicas: 1`; `strategy: Recreate` | Record new git SHA, container image tag, Helm revision, and `bff.search.*` env values. |

### Non-Negotiable Data Safety Rules
1. **NEVER seed, mutate, or run write-soak ingestion against existing projects** (`clearing`, `risk`, `trading`, `nick_personal`, `qi-ui-stress-validation`). Read-only queries only on those projects!
2. Run all ingestion writes, synthetic dense launches, filter-tampering tests (`TC-AF-*`), and delete-mid-paging tests **strictly inside dedicated disposable staging projects** (e.g. `qi-fte-poc` for Tier L read/reconcile; `qi-fte-soak` for CI ingestion soak + `qi-fte-unconfigured` for Path D `never_configured`).
3. Clean up all temporary soak launches and record leftover temporary filters (`expected: []`) after testing.
4. Load all test tokens strictly from runtime environment variables (e.g. `QA_TOKEN_MEMBER`, never CLI args echoed in `ps` or checked into git).

---

## 2. Real Non-Admin RBAC & Lifecycle Verification Matrix (`TC-STG-001`)

> **Why Mandatory:** Discovery POC evidence ran under sandbox account `nick` temporarily promoted to `userRole: ADMINISTRATOR`. In `service-api@5.15.6` (`ProjectExtractor.java:74-76, 117-133`), admins short-circuit project membership and project-role checks. Therefore **discovery results prove NOTHING about non-admin RBAC**. Real non-admin accounts are mandatory at Stop Point 2.

### 2.1 Non-Admin Account Matrix (Primary Release Proof)

*(Placeholder account names — provisioned strictly by authorized environment owner during Stage 2; passwords/tokens excluded from repo.)*

| Placeholder Account | `userRole` | Assigned Project(s) & `projectRole` | Expected `/executions/search` Mode | Expected Page 2 Cursor | Expected `/executions/facets` | Expected `/evidence?mode=search_preview` | Unassigned Project Call |
|---|---|---|---|---|---|---|---|
| `qa_v3_pm` | `USER` | `qi-fte-poc`: **`PROJECT_MANAGER`** | `200` `strategy_a_plus` | `200` `strategy_a_plus` | `200` (`launch` & `item`, 0 counts) | `200` (`3–4` upstream calls) | `403 project_forbidden` |
| `qa_v3_member` | `USER` | `qi-fte-poc`: **`MEMBER`** | `200` `strategy_a_plus` | `200` `strategy_a_plus` | `200` | `200` | `403 project_forbidden` |
| `qa_v3_customer` | `USER` | `qi-fte-poc`: **`CUSTOMER`** | `200` `strategy_a_plus` | `200` `strategy_a_plus` | `200` | `200` | `403 project_forbidden` |
| `qa_v3_operator` | `USER` | `qi-fte-poc`: **`OPERATOR`** | **`200` `path_d_bounded`** (`K <= 18`, `operator_filter_id_restricted`)* | `200` `path_d_bounded` | `200` | `200` (`DEFAULT` only) | `403 project_forbidden` |
| `qa_v3_unassigned` | `USER` | *Other project only* (NOT `qi-fte-poc`) | **`403 project_forbidden`** | **`403 project_forbidden`** | **`403 project_forbidden`** | **`403 project_forbidden`** | `403 project_forbidden` |
| *(no / expired token)* | — | — | **`401 unauthorized`** + `WWW-Authenticate: Bearer` | `401` | `401` | `401` | `401` |

\* *Also execute 1 direct read-only probe with `qa_v3_operator` against RP `GET /api/v1/qi-fte-poc/item?filterId={anchorId}&page.size=1` to confirm live upstream returns `403 ACCESS_DENIED` while `filter.eq.launchId={id}` returns `200`, validating `GetTestItemHandlerImpl.java:214-220` empirically.*

### 2.2 Live Mid-Session Role Transition & Revocation Scenarios
1. **Role Demotion (`MEMBER → OPERATOR`):**
   - `qa_v3_demote` runs Page 1 on `qi-fte-poc` as `MEMBER` (`strategy_a_plus`), obtains `nextCursor`, and warms `/facets` cache.
   - Owner demotes `qa_v3_demote` to `OPERATOR` on `qi-fte-poc`.
   - Immediately replay `nextCursor` on Page 2 → assert **`409 session_permission_changed`** (`consistencyStatus: 'stale_refresh_required'`).
   - Call `/facets` within `60 s` TTL → assert cache miss (`cached: false`) under new `effectiveAuthScopeKey`.
   - Submit fresh Page 1 search → assert **`200 path_d_bounded`** (`K <= 18`).
   - Verify browser UI clears prior `strategy_a_plus` results immediately.
2. **Access Revocation (`MEMBER → removed`):**
   - `qa_v3_revoke` loads Page 1 + opens Evidence Inspector + warms `/facets` cache. Concurrently verify `qa_v3_member` also holds a warm session & `/facets` cache.
   - Owner removes `qa_v3_revoke` from `qi-fte-poc`.
   - `qa_v3_revoke` calls Page 2 cursor, `/facets` (within `60 s`!), and `/evidence` → assert **`403 project_forbidden`** on all 3 (zero stale cache hit!).
   - Confirm `qa_v3_member`'s session & `/facets` cache remain unaffected (scoped eviction!).
   - Confirm `qa_v3_revoke`'s browser UI wipes cached results, applied criteria, page cache, and closes Evidence Inspector.
3. **Cross-Viewer Cursor Isolation:**
   - `qa_v3_member` submits `qa_v3_pm`'s valid `nextCursor` on `qi-fte-poc` → assert **`410 search_session_expired`** (no cross-user session-existence oracle).
4. **Concurrent Two-Viewer Identity Propagation:**
   - Alternate/overlap requests from `qa_v3_member` and `qa_v3_operator` (respecting `c = 1`) and verify zero cross-user response bleed.

### 2.3 Separate `ADMINISTRATOR` Record (Quarantined from Non-Admin Table)
Recorded in a **separate table** inside the Stage 2 report:
- `ADMIN` on **assigned** project (`ADMIN_SEE_ALL_PROJECTS=false`) → `200 strategy_a_plus`.
- `ADMIN` on **unassigned** project (e.g. `superadmin_personal` / `default_personal`, `ADMIN_SEE_ALL_PROJECTS=false`) → **`403 project_forbidden`** (proving BFF fails closed even when direct RP allows admin bypass!).
- If any non-admin account cannot be provisioned in staging due to environment constraints, **mark `TC-STG-001` as `INCOMPLETE / BLOCKED` — NEVER substitute `ADMIN` results as non-admin proof!**

---

## 3. Production-Shaped Data & Page-by-Page Reconciliation Protocol (`TC-STG-002`)

Reconcile through the **final production BFF endpoint** (`GET /portfolio/api/projects/:p/executions/search` + `GET .../items/:id/evidence?mode=search_preview`) — NOT direct ReportPortal POC scripts!

### 3.1 Required Dataset Shapes

| # | Dataset Shape | Target Staging Project | Mutation Policy | Expected Cardinality / Features | Required Reconciliation Queries |
|---|---|---|---|---|---|
| **S1** | Typical governed project | `clearing` | **READ-ONLY** | Existing real/seeded stream runs, multi-key launch & case attributes | `status=FAILED` + `window=30d`; `lattr` + `scenarioName`; `testCaseId` exact; empty-result check |
| **S2** | Multi-page Tier L project | `qi-fte-poc` | Read + isolated anchor filter checks | `540` `DEFAULT` launches, `43,200` stat cases (`80`/launch), `D000` `DEBUG` (10), `L0017` `INTERRUPTED`, `3` empty containers, `TC-COL-FB`/`TC-COL-Ea` hash collision, `pf.ref:batch:2026:01` colon attr, bare tags | Full sequential scan within `200`-launch cap (`16,000` cases = `160` pages @ `100` or sampled query subsets); exact `TC-COL-FB` (excludes `TC-COL-Ea`); `lattr` OR key (`pf.env:sit` OR `uat`) + AND key; `includeInterrupted=false` vs `true` |
| **S3** | **Dense launch (`500–2,000` cases/launch)** | `qi-ui-stress-validation` *(read-only)* **or** disposable `qi-fte-dense` clone | **READ-ONLY** on `qi-ui-stress-validation` | Single/few launches with `500–2,000` leaf executions (tests `mode=search_preview` speed vs legacy 15,000-leaf load & `BENCH-07` `HAVING` scaling on dense runs!) | `launchName` targeting dense launch; `iattr` combined query; open detail on row ranked `#1`, `#500`, and last page |
| **S4** | **Shared System Test Launch** | Dedicated launch in `clearing` or `qi-fte-poc` | Disposable if seeded | Single physical launch combining multiple components/instruments, duplicate `testCaseId` Scenario Outlines, retries | Combined `lattr` + `iattr` + `status=FAILED`, verify distinct `(project, launchId, itemId)` & accurate `pageDuplicateInLaunch` |
| **S5** | **Rare combined tags** *(empty-page refill)* | `qi-fte-poc` or `qi-fte-soak` | Disposable if seeded | Rare `iattr` where first `>= 100–500` upstream rows are inherited launch attributes | Verify refill loop across empty post-filtered pages, `totalAccuracy: 'upper_bound'` from Page 1, tightening `upperBoundTotalElements`, and `empty_slice_more_available` + `nextCursor` continuation when budget exhausted |
| **S6** | **Unconfigured project (Path D `K <= 18`)** | `qi-fte-unconfigured` (`> 20` completed launches, **no** `qi-all-default-launches`) | Disposable | Interleaved timestamps across `22+` launches (`> 1` page per launch) | Full multi-page scan `Page 1..N` verifying `coveredLaunchCount = 18`, strict `(startTime DESC, itemId DESC)` global order, `0` duplicates/skips |

### 3.2 Exact Tuple-Set Reconciliation Method
For each query `Q` in `S1..S6`:
1. **Oracle set `O(Q)`:** Independently compute the exact covered `launchId[]` matching `Q`'s launch filters (via `GET /api/v1/{p}/launch`, sorted `startTime DESC, id DESC`, applying cap `200` / horizon `2,000` / URL `4,096 B` or Path D `18`, excluding `DEBUG`/`IN_PROGRESS` and `INTERRUPTED` unless `includeInterrupted=true`). For each covered `launchId`, page all leaves via single-launch `GET /api/v1/{p}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1`, apply exact client-side predicates (leaf guard, exact case-sensitive `testCaseId`, item's OWN `raw.attributes` & bare tags for `iattr`, status, `issueType`, `hasRetries`, case-insensitive `scenarioName`), and sort by `(startTimeMs DESC, itemId DESC)`.
2. **System-under-test set `S(Q)`:** Execute `Q` through BFF `GET /portfolio/api/projects/{p}/executions/search` using a **non-admin** token (`qa_v3_member` for A+, `qa_v3_operator` or `S6` for Path D), following opaque `nextCursor` from `Page 1` until `hasNext === false` (or `page === 200`).
3. **Compare:**
   - `missing = O(Q) \ S(Q)` → **must be `0`**
   - `extra = S(Q) \ O(Q)` → **must be `0`**
   - `duplicates = count(S(Q)) - count(unique(S(Q)))` → **must be `0`**
   - `orderInversions` against `(startTimeMs DESC, itemId DESC)` → **must be `0`**
   - Verify `pagination.totalAccuracy`, `totalElements`, `upperBoundTotalElements`, `coverage.candidateLaunchCount`, `coverage.coveredLaunchCount`, `coverage.truncationReasons`, and `warnings[]`.
4. **Live ReportPortal `5.15.6` Contract Assumptions to Confirm During `TC-STG-002`:**
   - Exact JSON casing of `UserFilter.type` (`"Launch"` vs `"launch"`).
   - Whether `GET /v1/{p}/launch` accepts `filter.in.status=PASSED,FAILED` and how `STOPPED` / `CANCELLED` launches behave.
   - Real-project attribute special characters: `+`, `&`, `#`, `%`, `_`, `/`, `\`, `;`, `"`, `'`, CJK (`保證金`), emoji, empty/null `testCaseId`, and bare tags.
   - Anchor filter live tampering on disposable `qi-fte-soak`: modify condition → `409 anchor_filter_modified`; invert `orders[0]` to `ASC` → `409`; delete declared filter → `409 anchor_filter_deleted`; delete + recreate mid-session → `409 anchor_filter_recreated`; explicit `fallbackMode=bounded_path_d` → `200 path_d_bounded`.
   - Exact detail open (`mode=search_preview`) on sample hits from Page 1, middle page, last page, `INTERRUPTED`, `>400th`, and deleted item (`404 target_not_found`, zero substitution).
   - Unexecuted tiers note: record explicitly if `Tier XL` (`1,620L / 129,600` cases) and `Stress` (`3,000L / 300,000` cases) remain **`UNEXECUTED`** due to local sandbox limits.

---

## 4. Repeated `>= 60 s` Concurrent CI Ingestion Soak & Latency Gates (`TC-STG-004` & `TC-STG-005`)

> **Why Mandatory:** Discovery Deep Probe `P5` at Tier L only overlapped `2` searches across `1.519 s` of ingestion! Per handoff L105–106, release sign-off requires **sustained `>= 60 s` repeated runs** comparing baseline no-search vs active `c = 1` search, counting **confirmed writes + read-backs**.

### 4.1 Experimental Design (`A-B-A-B` Interleaved Blocking)
To neutralize JVM JIT warmup, PostgreSQL buffer cache warming, and host thermal drift:
1. **Pre-flight Warmup (`30 s`, discarded):** Run 1 disposable 50-item launch ingestion + 5 representative BFF searches.
2. **Interleaved Runs (`>= 2` repetitions per arm; run `3rd` pair `A3/B3` if baseline coefficient of variation `CV > 5%`):**
   - **Arm `A1`** — Baseline CI ingestion ONLY (**0 searches**), duration **`>= 60 s`** (recommend `75 s` wall clock, discarding first/last `5 s` ramp edges or measuring exact closed launches inside `[0, 60s]`).
   - `15 s` cooldown (confirm 0 active queries in `pg_stat_activity`).
   - **Arm `B1`** — Identical CI ingestion stream **+ active `c = 1` BFF cross-launch search workload**, duration **`>= 60 s`**.
   - `15 s` cooldown.
   - **Arm `A2`** — Baseline CI ingestion ONLY, duration **`>= 60 s`**.
   - `15 s` cooldown.
   - **Arm `B2`** — Identical CI ingestion + active `c = 1` search workload, duration **`>= 60 s`**.

### 4.2 CI Ingestion Generator Specification (Disposable `qi-fte-soak` Only)
- Concurrency: match realistic CI pipeline load (e.g. `2` parallel reporter workers reporting realistic Cucumber/JUnit launches continuously over the `>= 60 s` window).
- Each launch reports: `start launch` (with 5 launch attrs) → `4 suites` → `40–80` leaf `STEP` items (with `3–4` item attrs, `1` bare tag, `10%` `FAILED` w/ error logs, `5%` retry) → `finish launch`.
- **Throughput Metric (Write Receipt + Read-Back Verified!):**
  - Record every `POST /item` & `PUT /item/{uuid}` receiving HTTP `200/201` ack with `uuid`/`id` (`acked_items`).
  - After each arm finishes (during cooldown), execute independent read-back query per reported `launchId` (`GET /v1/qi-fte-soak/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&page.size=1`) and sum `page.totalElements` (`readback_items`).
  - Confirm `readback_items === acked_items` (log any discrepancy as write-integrity failure!).
  - Compute confirmed throughput:
    $$\text{throughput}_{\text{run}} = \frac{\text{readback\_items}}{\text{elapsed\_seconds}}$$
  - Compute degradation:
    $$\text{drop\_pct} = \frac{\overline{\text{throughput}}_{A} - \overline{\text{throughput}}_{B}}{\overline{\text{throughput}}_{A}} \times 100\%$$
  - Also report **min, max, median, and worst-pair drop** (never hide variance behind a single average!).

### 4.3 Arm `B` Search Workload Mix (Executed Against `qi-fte-poc` Tier L via Final BFF, Non-Admin Token)
Single continuous worker (plus separate normal-load second user polling realistically every `5–8 s` to measure normal-load `429` rate under `c = 1`):
- `35%` — General Tier L first-page search (`scenarioName`, `status=FAILED + window=14d`, `lattr + name`)
- `25%` — Multi-page cursor navigation (`Page 1 → Page 2 → Page 3` @ `pageSize=50`)
- `20%` — Complex queries (`lattr + iattr` `BENCH-07`-style, multi-page post-filter refill, rare tags)
- `10%` — Exact `testCaseId` (`TC-COL-FB`) & Path D bounded fallback (`OPERATOR` token / unconfigured project)
- `10%` — On-demand detail inspection (`3` consecutive `/items/:id/evidence?mode=search_preview` calls) + periodic explicit client cancel (`1` cancel every `~20 s` to exercise `DRAIN_HOLD` honestly!)

### 4.4 Standalone Latency Benchmark Matrix (`TC-STG-005`, `Cold` + `N >= 20` Warm Samples)

| Profile ID | Tier / Shape | Query Shape (via Traefik → BFF → RP) | Samples | Gate Threshold |
|---|---|---|---:|---:|
| `LAT-01` | Tier L (`540L / 43,200`) | First page: `status=FAILED&window=14d&windowExplicit=true&pageSize=50` | `1 cold + 20 warm` | **`P95 <= 3,000 ms`** |
| `LAT-02` | Tier L (`540L / 43,200`) | First page: `scenarioName=variation margin&pageSize=50` | `1 cold + 20 warm` | **`P95 <= 3,000 ms`** |
| `LAT-03` | Tier L (`540L / 43,200`) | First page: `scenarioName=保證金` (CJK) | `1 cold + 20 warm` | **`P95 <= 3,000 ms`** |
| `LAT-04` | Tier L (`540L / 43,200`) | First page: `testCaseId=TC-CORE-001` (exact + hash guard) | `1 cold + 20 warm` | **`P95 <= 3,000 ms`** |
| `LAT-05` | Tier L (`540L / 43,200`) | First page: `lattr=pf.env:sit&scenarioName=position` | `1 cold + 20 warm` | **`P95 <= 3,000 ms`** |
| `LAT-06` | Tier L (`540L / 43,200`) | Page flip: `Page 1 → Page 2 → Page 3` (`cursor`) | `1 cold + 20 warm` | **`P95 <= 3,000 ms`** |
| `LAT-07` | Tier L (complex) | `lattr=pf.env:sit&iattr=component:margin-calc` (`BENCH-07` + own-tag post-filter + `T3` post-check) | `1 cold + 20 warm` | **`P95 <= 8,000 ms`** |
| `LAT-08` | Tier L (complex) | Rare combined `lattr` (1 OR key + 1 AND) + `2 iattr` triggering multi-page refill | `1 cold + 20 warm` | **`P95 <= 8,000 ms`** |
| `LAT-09` | Dense launch (`500–2,000`/L) | `launchName` / `iattr` on dense launch | `1 cold + 10 warm` | **`P95 <= 8,000 ms`** |
| `LAT-10` | Path D (`K = 18` serial) | `OPERATOR` or unconfigured project `Page 1` & `Page 2` k-way merge | `1 cold + 10 warm` | **`P95 <= 8,000 ms`** |
| `LAT-11` | Detail preview | `GET /items/:id/evidence?launchId=...&mode=search_preview` (incl. dense launch!) | `1 cold + 20 warm` | Record P50/P95/P99 *(informational; confirm fast 3–4 call load)* |

### 4.5 Mandatory Release Gate Thresholds Summary

| Gate ID | Metric | Pass Threshold | Formula / Source |
|---|---|---|---|
| **RG-01** | Confirmed CI ingestion throughput drop (`Arm B` vs `Arm A`) | **`<= 10.0%`** | Verified write receipt + read-back across `>= 2` × `>= 60 s` runs per arm |
| **RG-02** | Normal-load HTTP `429 search_busy` rate | **`< 5.0%`** | `count(429) / total_valid_search_requests * 100` in Arm B |
| **RG-03** | General Tier L first-page latency (`LAT-01..06`) | **`P95 <= 3,000 ms`** | Nearest-rank P95 over warm samples (cold reported separately) |
| **RG-04** | Complex query latency (`LAT-07..10`) | **`P95 <= 8,000 ms`** | Nearest-rank P95 over warm samples *(if dense fails, tighten `maxLaunches` & re-test!)* |
| **RG-05** | Unexpected HTTP `5xx` error rate | **`0.0%`** | Excluding deliberate fault-injection tests |
| **RG-06** | Peak concurrent active search queries on PostgreSQL | **`<= 1` steady-state** | `pg_stat_activity` polling (abort residuals reported separately under `TC-STG-003`) |
| **RG-07** | Write read-back integrity (`readback_items === acked_items`) | **`100.0%`** | Zero lost/unacknowledged CI test items during soak |

---

## 5. Independent PostgreSQL `18.6` Query Cancellation & `statement_timeout` Protocol (`TC-STG-003`)

*(Executed strictly from an authorized staging DBA / `kubectl exec` read-only observability session — **NEVER** from inside the BFF container!)*

1. **Inspect Live Timeout Configuration (Read-Only SQL):**
   ```sql
   SHOW statement_timeout;
   SHOW idle_in_transaction_session_timeout;
   SHOW lock_timeout;
   SELECT rolname, rolconfig FROM pg_roles WHERE rolconfig IS NOT NULL;
   ```
   Record exact verbatim values (baseline `configmap/reportportal-postgresql` confirmed `statement_timeout` unset = `0` unlimited!).
2. **Disconnect Cancellation Probe (`3` trials):**
   - Identify a heavy Strategy A+ `iattr` query on `qi-fte-poc` (or dense clone) completing normally in **`~2–5 s`**. Record baseline normal completion time `T_normal_ms`.
   - Start polling `pg_stat_activity` every `100 ms`:
     ```sql
     SELECT pid, state, wait_event_type, wait_event,
            round(extract(epoch from (now() - query_start)) * 1000) AS elapsed_ms,
            left(regexp_replace(query, '''[^'']*''', '''<REDACTED>''', 'g'), 100) AS redacted_sql
     FROM pg_stat_activity
     WHERE state = 'active' AND query ILIKE '%test_item%' AND pid <> pg_backend_pid();
     ```
   - Issue `GET /portfolio/api/projects/qi-fte-poc/executions/search?...` through BFF; forcibly close the client TCP socket at **`t = 250 ms`**.
   - Record:
     - Whether PostgreSQL logs `ERROR: canceling statement due to user request` (true `PQcancel` propagation) **OR** runs to completion (`elapsed_ms ≈ T_normal_ms`).
     - Residual server execution time `T_residual_ms = T_pg_end - T_client_disconnect`.
     - BFF stdout redacted log confirming `event: "search_slot_drain_hold"`, `drainOutcome: "unknown_drain"`, and `429 search_busy` returned to an immediate follow-up probe during `DRAIN_HOLD`.
3. **Calibration & Stop Point 2 Decision Rule:**
   - **`T_residual_ms < 500 ms` (true cancellation confirmed):** `SEARCH_ABORT_DRAIN_HOLD_MS=3000` is sufficient.
   - **SQL runs to completion after disconnect AND `statement_timeout = 0`:**
     - **MUST** be flagged prominently in the Stop Point 2 Release Gate Recommendation!
     - Set `SEARCH_ABORT_DRAIN_HOLD_MS >= P95(T_residual_ms)` (e.g. `5000–10000 ms`) via Helm values without code rebuild.
     - Document optional DBA/ops action (outside BFF code): configure `statement_timeout` (e.g. `15s–30s`) scoped safely so batch merge/cleanup/migration jobs are unaffected; re-test if applied.

---

## 6. Live Kubernetes `Recreate` Rollout, Kill-Switch & Redaction Verification (`TC-STG-006` + `TC-AUTH-006`)

1. **Non-Overlapping Rollout Proof (`Recreate`):**
   - Verify rendered manifest has `spec.strategy.type: Recreate` and `spec.replicas: 1`.
   - Start background pod watcher (`kubectl get pods -n rp-portfolio -l app.kubernetes.io/name=rp-portfolio -w --output-watch-events`) + timestamped search probe loop.
   - Trigger `helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values --set podAnnotations.qaRolloutProbe="$(date +%s)"`.
   - Assert from timestamped log: **old pod completely terminated BEFORE new pod became `Ready`**, `max(simultaneous search-serving pods) === 1`, and `max(concurrent upstream search calls) === 1`. Record observed brief restart unavailability window (`expected ~5–15 s`).
2. **Helm Multi-Replica Guard Proof:**
   - Run `helm template rp-portfolio deploy/helm/rp-portfolio --set bff.search.enabled=true --set bff.search.coordinationMode=single-pod --set replicaCount=2` → assert **non-zero exit** with `fail` guard message.
3. **Emergency Kill-Switch Proof (`< 30 s`, Zero Code Change):**
   - Time `helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values --set bff.search.enabled=false`.
   - Assert `/executions/search` & `/executions/facets` return `404 search_feature_disabled` (for authorized user; `403` for unauthorized!) and `ProjectOverviewDto.features.crossLaunchSearchEnabled === false` in **`< 30 s`**.
   - Also test `--set bff.search.facetsEnabled=false` (confirm manual tag search continues working!).
4. **Live Log & Header Confidentiality Check:**
   - Submit sentinel query `scenarioName=QA_REDACT_SENTINEL_7391&lattr=env:sit` and malformed `lattr=bad,QA_REDACT_SENTINEL_7391`.
   - Verify `Cache-Control: private, no-store`, `Pragma: no-cache`, `Vary: Authorization` on both `200` and `400`.
   - Grep `kubectl logs deploy/rp-portfolio -n rp-portfolio`, API pod logs, metrics endpoint, and response error JSON for `QA_REDACT_SENTINEL_7391` and token prefixes → **must be `0` hits**.
   - **Production Proxy Gate Reminder:** Confirm staging Traefik has `--accesslog` off, and record mandatory production deployment checklist item to scrub `?query` strings (`RequestPath=drop` in Traefik / `$uri` in NGINX) whenever edge access logging is enabled!

---

## 7. Pre-Staging Local Automated Regression Gate (Stage 2)

Before starting any staging soak, both workspaces MUST pass cleanly (Developer self-run + Independent QA re-verification):
- `cd bff && npm test && npm run typecheck && npm run build`
- `cd prototype && npm test && npm run typecheck && npm run build` *(record any pre-existing React SSR `useLayoutEffect` / Vite bundle-size warnings distinctly from new warnings!)*
- Browser Playwright suite re-walked against the **live React SPA** across `1280×720`, `1440×900`, `1728×1117`, `1920×1080` (+ `125%` zoom where supported).

---

## 8. Stop Point 2 Evidence Reporting Template & Pass/Fail Rules

### Mandatory Honest Verdict Taxonomy
- **`PASS`:** Executed end-to-end against final Stage 2 build on isolated staging; all assertions & thresholds met with raw archived evidence (redacted).
- **`FAIL`:** Executed; `>= 1` hard gate, RBAC assertion, data reconciliation tuple, or concurrency invariant failed. **Blocks pilot rollout** until fixed & re-verified (or cap tightened & re-verified).
- **`INCOMPLETE_ENV_LIMIT`:** Environment prevented execution (e.g. missing non-admin account, disk/CPU limit blocking XL tier). **NEVER rounded up to `PASS`!** Must record exact missing prerequisite + complete every other verifiable item.
- **`NOT_RUN`:** Not executed yet.

### Copy-Pasteable Summary Table (Populate at Stop Point 2)

```markdown
## Stage 2 Isolated Staging Release Evidence Summary
- **Executed At:** `<ISO-8601 UTC>` · **Executor:** Independent Tester / QA Agent
- **Git Commit / Image:** `<sha>` / `rp-portfolio:<tag>` · **Helm Chart / Rev:** `<ver>` / `<rev>`
- **Upstream RP API / PG:** `5.15.6` / `18.6` · **CPU/RAM Caps:** API `<cap>`, PG `<cap>`
- **Credentials / Prod Data Sanitization Check:** `<0 hits confirmed>`

| Gate / Case | Dataset & Sample Size | Measured Result | Threshold / Expected | Verdict (`PASS`/`FAIL`/`INCOMPLETE_ENV_LIMIT`/`NOT_RUN`) | Redacted Evidence Ref |
|---|---|---:|---:|---|---|
| `TC-STG-001` Non-Admin RBAC | `PM/MEMBER/CUSTOMER/OPERATOR/unassigned/demote/revoke` | — | 100% match (ADMIN separate!) | `NOT_RUN` | — |
| `TC-STG-002` Tuple Reconciliation | `S1..S6` (`N` queries, `M` tuples) | — | `0` missing / `0` extra / `0` dup | `NOT_RUN` | — |
| `TC-STG-003` PG Cancel & Timeout | `3` abort trials @ `250 ms` | `statement_timeout=?`, `T_res=?` | Measured & `DRAIN_HOLD` calibrated | `NOT_RUN` | — |
| `TC-STG-004` Soak Throughput (`RG-01`) | `>=2×60s` Arm A vs Arm B (receipt+readback) | — | **`<= 10.0%` drop** | `NOT_RUN` | — |
| `TC-STG-004` Normal `429` Rate (`RG-02`) | Arm B total search requests (`N=?`) | — | **`< 5.0%`** | `NOT_RUN` | — |
| `TC-STG-005` Tier L First-Page (`RG-03`) | `LAT-01..06` (`1 cold + 20 warm` each) | — | **`P95 <= 3,000 ms`** | `NOT_RUN` | — |
| `TC-STG-005` Complex Query (`RG-04`) | `LAT-07..10` (`1 cold + 10–20 warm` each) | — | **`P95 <= 8,000 ms`** | `NOT_RUN` | — |
| `TC-STG-006` `Recreate` Rollout & Kill-Switch | Live `helm upgrade` + flag off | — | `<= 1` pod, kill `< 30 s` | `NOT_RUN` | — |
| Unexecuted Tiers *(explicit)* | `Tier XL (129,600)`, `Stress (300,000)` | — | Disclosed honestly | `NOT_RUN` | — |

### Pilot Recommendation (Stop Point 2 — Awaiting Explicit Initiating User Approval)
- **QA Recommendation:** `<GO_CONTROLLED_PILOT | HOLD_FIX_REQUIRED>`
- **Recommended Initial Pilot Project & Caps:** `<project>`, `maxLaunches=200` (or tighter), `maxConcurrent=1`, `abortDrainHoldMs=<calibrated>`
- **Open Blockers / Known Risks:** `<list explicitly>`
- **Human Sign-Off:** **PENDING — Pilot MUST NOT open until initiating user explicitly confirms in conversation.**
```
