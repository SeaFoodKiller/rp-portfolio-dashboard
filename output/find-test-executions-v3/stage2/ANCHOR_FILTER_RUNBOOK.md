# Operational Runbook — Anchor Saved Filter & Emergency Controls (`Find Test Executions MVP`)

> **Status:** Official Frozen Release **`v0.6.0`** (authorized `2026-12-13T22:05:09+08:00`) · **Active-Project Pilot Activation: NOT AUTHORIZED (Default-Off)**  
> **Default Shipped Posture:** `ENABLE_CROSS_LAUNCH_SEARCH="false"` · `SEARCH_ALLOWED_PROJECTS=""` *(strict fail-closed = 0 projects enabled)*  
> **Target Upstream:** ReportPortal `26.0.7` (`service-api:5.15.6`, `postgres:18.6`) · **Chart:** `deploy/helm/rp-portfolio` (`0.3.0`; frozen `v0.5.7` rollback baseline preserved)  
> **Authoritative Release Guide:** [CURRENT_RELEASE.md](../../../CURRENT_RELEASE.md) · **Contract References:** [BACKEND_CONTRACT_V3.md](../contract/BACKEND_CONTRACT_V3.md) (§5.2–§5.3, §6.2) · [CONCURRENCY_AND_ROLLOUT_V3.md](../contract/CONCURRENCY_AND_ROLLOUT_V3.md) (§2, §6) · [HUMAN_ACCEPTANCE_RECORD.md](../acceptance/HUMAN_ACCEPTANCE_RECORD.md) (Decisions `3c–3e`)

---

## 1. One-Time Anchor Saved Filter Provisioning (`qi-all-default-launches`)

The Portfolio BFF is **strictly read-only** (`GET`/`HEAD` only) and **never** creates, edits, or deletes Saved Filters in ReportPortal. Before enabling Strategy A+ (frozen `v0.6.0` envelope: `<= 50` launches, `<= 8,000` estimated items, `2,000`-launch horizon) on an approved project, a `PROJECT_MANAGER` (or assigned `ADMINISTRATOR`) creates **one** project-level Saved Filter:

### Exact Required Specification (All 6 BFF Assertions)
| Field | Required Value | Rejected Examples |
|---|---|---|
| **Filter `name`** | `qi-all-default-launches` *(exact, case-sensitive, unique in project)* | `QI-All-Default-Launches`, duplicate names |
| **Filter `type`** | `Launch` *(validated case-insensitively as `launch`)* | `TestItem`, `Log` |
| **`conditions`** | **Exactly `1` condition** (`negative` omitted or `false`) | `0` conditions, `>= 2` conditions, extra `pf.env` tags |
| **`conditions[0]`** | `filteringField: "number"`, `condition: "gte"`, `value: "1"` | `value: "10"`, `value: "0"`, `condition: "!gte"` |
| **`orders[0]`** | `sortingColumn: "startTime"`, `isAsc: false` *(newest first!)* | `isAsc: true` *(inverts the 2,000-launch horizon!)* |
| **`orders[1]`** *(optional)* | `sortingColumn: "number"` (or `"id"`), `isAsc: false` | Any `isAsc: true`, or `>= 3` sort keys |

### Option A — ReportPortal UI Steps
1. Open the target project in ReportPortal (`Launches` → `Filters` → **Add filter**).
2. Add condition: **Launch number** → **Greater than or equal (`>=`)** → **`1`**. Remove any other condition.
3. Sort table by **Start time (descending — newest first)**.
4. Click **Save** and name the filter **`qi-all-default-launches`**. *(In RP `5.15.6`, all saved filters in a project are visible across assigned project members.)*

### Option B — Read/Create via Authorized PM REST Call *(Manual Ops Only — Never Called by BFF)*
*(Never embed or log credentials; source `RP_PM_TOKEN` transiently from your interactive session.)*
```bash
curl -sS -X POST "${RP_ORIGIN}/api/v1/${PROJECT}/filter" \
  -H "Authorization: Bearer ${RP_PM_TOKEN}" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json" \
  -d '{
    "name": "qi-all-default-launches",
    "type": "Launch",
    "conditions": [{ "filteringField": "number", "condition": "gte", "value": "1" }],
    "orders": [
      { "sortingColumn": "startTime", "isAsc": false },
      { "sortingColumn": "number", "isAsc": false }
    ]
  }'
```
Record the returned numeric `id` (`<FILTER_ID>`) if you wish to pin it explicitly.

### Read-Only Verification Check
```bash
curl -sS "${RP_ORIGIN}/api/v1/${PROJECT}/filter?filter.eq.name=qi-all-default-launches&page.size=5" \
  -H "Authorization: Bearer ${RP_PM_TOKEN}" \
  -H "Accept: application/json" | jq '.content[] | {id, name, type, conditions, orders}'
```

---

## 2. Declaring Expected Anchor Filters (Decision `3d` — Restart Caveat)

Because ReportPortal `5.15.6` has **zero owner protection** on Saved Filters (any assigned member can edit or delete a project filter) and the BFF is stateless/read-only, **declare every provisioned project** in Helm values so deletion is reliably distinguished from `never_configured` **even across pod restarts**:

- **Fast CSV env config (recommended):**
  ```yaml
  search:
    expectedAnchorProjects: "clearing,risk"
    # Optional explicit filterId pinning (format: "<project>:<positiveInt>"):
    # expectedAnchorProjects: "clearing:42,risk:57"
  ```
- **Alternative YAML map in `portfolio.searchAnchorFilters` (`streams.yaml`):**
  ```yaml
  portfolio:
    searchAnchorFilters:
      clearing:
        expected: true
        # filterId: 42
  ```
- **Precedence:** Declarative config (`expectedAnchorProjects` / `searchAnchorFilters`) → Active continuation session pin → In-process observed filter map (`observedConfiguredProjects`) → `never_configured` (auto-routes to Path D `K <= 18`).
- **Stateless Restart Caveat (Honest Limit):** If a project has `qi-all-default-launches` provisioned **without** declaring it in `search.expectedAnchorProjects`, and the BFF pod restarts *and* the filter is deleted before the first post-restart request, the restarted read-only BFF cannot distinguish deletion from `never_configured` and will fall back to Path D (`anchor_filter_never_configured`). Always update `search.expectedAnchorProjects` when provisioning a project!

---

## 3. Triaging `409 Conflict` Anchor Integrity Events (Decision `3e`)

`SEARCH_ANCHOR_POSTCHECK` defaults to **`true`**: the BFF validates `qi-all-default-launches` immediately **before** (`T1`) and **after** (`T3`) every Strategy A+ `GET /item` query (zero cross-request TTL caching of filter validity!).

| HTTP Error Code | Cause | User Impact / Safe Fallback | Operator Remediation |
|---|---|---|---|
| **`409 anchor_filter_modified`** | `T1` pre-check or `T3` post-check detected edited condition, `type != Launch`, extra condition, inverted sort (`startTime ASC`), or duplicate name. | BFF fails closed (zero narrowed rows exposed). Users can explicitly retry with `fallbackMode=bounded_path_d` (`K <= 18`). | Inspect filter JSON via read-only `GET /filter` above. Restore exact `number gte 1` + `startTime DESC` (and audit who edited it in RP Activity stream). |
| **`409 anchor_filter_deleted`** | Filter absent on a declared (`search.expectedAnchorProjects`) or previously observed project, or deleted between `T1` and `T2` (`GET /item` returned `404`). | BFF fails closed; does **not** silently fall back without `fallbackMode=bounded_path_d`. | Recreate `qi-all-default-launches` per §1. If `filterId` was pinned (`project:<id>`), update Helm `expectedAnchorProjects` with the new ID. |
| **`409 anchor_filter_recreated`** | Filter was deleted and recreated with the same name (**new `id`**) between Page 1 and Page 2+ of an active cursor session. | Active session is invalidated (`consistencyStatus: stale_refresh_required`). Fresh Page 1 immediately validates & adopts the new `id` (unless old ID was pinned). | Confirm new filter matches §1; inform affected viewers to re-run from Page 1. Update pinned ID if pinning is used. |

> **Residual ABA TOCTOU Limitation:** Because ReportPortal `5.15.6` `UserFilter` lacks an `ETag`/version counter and has no atomic validate-and-query API, if someone modifies a filter *after* `T1` and restores it identically *before* `T3`, an HTTP-only read-only client cannot prove the transient change on Page 1 (subsequent pages surface `consistencyStatus: drift_detected` if `totalElements` shifts).

---

## 4. Concurrency, Rollout & Proxy Hygiene Guardrails (Decision `3c`)

- **Single global upstream search slot (`c = 1`, `queueMax = 0`):** Empirical Tier L soak proved `c = 1` = `6.40%` ingestion drop vs `c = 2` = `27.15%`.
- **Helm `replicaCount <= 1` guard:** Rendering with `search.enabled=true` and `replicaCount > 1` (while `coordinationMode=single-pod`) fails fast at `helm template` / `helm upgrade` time. **Never** run `kubectl scale --replicas=2` or deploy two separate `rp-portfolio` Helm releases targeting the same ReportPortal API!
- **Rollout strategy `Recreate` & graceful endpoint drain (`DEF-QA-S2-005` / `H-04`):** Automatically rendered when `search.enabled=true` (`terminationGracePeriodSeconds: 40`, `lifecycle.preStop: sleep 5`). Expect a brief **`~10–15 s`** `/portfolio` pause during `false→true` / `true→true` upgrades while the old pod drains Traefik endpoints (`5 s` `preStop`), finishes any active search + heavy `DRAIN_HOLD` (`<= 24 s`, hard exit guard `27 s`), sends `Connection: close` on shutdown responses, and exits cleanly before the new pod starts. During kill-switch (`true→false`, `RollingUpdate`), `preStop: sleep 5` lets Traefik move all traffic to the ready `searchEnabled=false` pod with **zero `503`/`504` errors** while preserving `<= 1` search-enabled pod (`~8.6 s < 30 s` SLA).
- **Abort `DRAIN_HOLD` telemetry:** Watch BFF stdout JSON logs for `event: "search_slot_drain_hold"` (`drainOutcome: "unknown_drain"`, zero query text!). Because closing a TCP socket does **not** guarantee PostgreSQL cancelled the SQL statement, tune `search.abortDrainHoldMs` / `search.abortDrainHoldHeavyMs` using staging `pg_stat_activity` evidence (`TC-STG-003`).
- **Production Ingress Query-String Scrubbing:** Cross-launch search uses `GET` query parameters (`scenarioName`, `testCaseId`, `lattr`, `iattr`). If production Traefik/NGINX/ALB enables access logging, **strip query strings** (Traefik: drop `RequestPath` query; NGINX: log `$uri`, not `$request_uri`) and keep upstream `RP_REQUESTLOGGING=false`.

### 4.1 Mandatory Minimum ReportPortal API & PostgreSQL Sizing (`Stage 2.1 H-01..H-04`)

Stage 2.1 bottleneck profiling (`EXPLAIN (ANALYZE, BUFFERS)`, cgroup v2 `cpu.stat`, `pg_stat_activity`, and factorial scaling across `(1,1)`, `(1,2)`, `(2,1)`, `(2,2)`, `(2,3)` CPU limits — [`STAGE21_INVESTIGATION_AND_CHANGES.md`](./STAGE21_INVESTIGATION_AND_CHANGES.md)) established **mandatory minimum upstream sizing** for enabling Cross-Launch Search alongside active CI test reporting:

| Operating Tier | Mandatory Min `reportportal-api` Limit | Mandatory Min `reportportal-postgresql` Limit | Helm Search Bounds | Verified Staging Behavior & Status |
|---|---|---|---|---|
| **Unsupported (`1/1` sandbox)** | `1 CPU / 2 GiB` | `1 CPU / 1 GiB` | `50L` | **UNSUPPORTED — FAILS `RG-01`** under saturation (`14.47%` QA / `22.75%` dev drop; PG `26–36%` & API `12–16%` CFS-throttled). **Do NOT deploy to production/pilot on `1/1`.** |
| **Frozen Supported Envelope (`v0.6.0`)** | **`>= 2 CPU / 2 GiB`** | **`>= 2 CPU / 1 GiB`** *(2 GiB recommended)* | **`maxLaunches: 50`**, **`maxEstimatedItems: 8000`**, **`pathDMaxLaunches: 18`**, **`maxConcurrent: 1`**, **`abortDrainHoldMs: 3000`**, **`abortDrainHoldHeavyMs: 8000`**, **`preStop: sleep 5`**, **`grace: 40s`** | **VERIFIED — ACCEPTED FOR LOW-CONCURRENCY INITIAL RELEASE:** QA `W1` saturated drop `6.38%` (`CV=4.33%`), `W2` fixed `45 l/s` drop `0.45%`, `Dense` `5L=8k` drop `8.80%`, single-user `W3a` `0.0%` `429`, `0%` operational `5xx`, `91,333/91,333` (`100%`) read-back, `0.0%` API & `<= 0.7%` PG throttling. *Multi-viewer note: `3` simultaneous active viewers (`W3b`) observed `11.11%` `429` (`> 5%`), which does NOT satisfy general multi-user `RG-02`; low-concurrency interactive use is the accepted scope.* |
| **Deferred (`100L` / `200L` / `c > 1`)** | — | — | `maxLaunches: 100/200`, `maxConcurrent > 1` | **DEFERRED / UNSUPPORTED in `v0.6.0`:** `100L` narrows `429` margin & doubles temp spill (`~420 MB/arm`); `200L` fails `RG-01` (`10.24%–12.20%`) even at `2/3` CPUs (`0%` throttle) due to `~504 MB/arm` PG temp-sort disk I/O. |

### 4.2 Dense Launch Volume Guard (`SEARCH_MAX_ESTIMATED_ITEMS`), Single-Launch Exception & Refill Deadline Handling

- **`search.maxEstimatedItems: 8000` (Helm & BFF default, min `500`) & Single-Launch Exception:** ReportPortal's `iattr` SQL cost scales linearly with **total statistical test cases** (`~0.41 ms/case`, `~19 KB temp spill/case`), not launch count alone. Using Step 1 `launch.statistics.executions.total` (**zero extra upstream calls**), Strategy A+ trims oldest tail launches once cumulative estimated cases would exceed `8,000`.
  - **Single-launch exception:** Strategy A+ **always keeps at least `1` launch**, even if the newest individual launch alone exceeds `8,000` cases (e.g., `10,000` cases). If older candidate launches follow it, they are trimmed (`coveredLaunchCount=1`, `itemBudgetTrimmedCount >= 1`, `estimatedCoveredItems > 8000`, `truncationReasons: ["estimated_item_budget_exceeded"]`, `complete=false`); if it is the sole candidate launch in the window, `coveredLaunchCount=1`, `itemBudgetTrimmedCount=0`, `estimatedCoveredItems > 8000`, `complete=true` (protected by `10 s` upstream timeout, `12 s` total deadline, `c=1`, `8 s` `DRAIN_HOLD`, and the refill deadline guard). Normal `80`-case launches (`50 × 80 = 4,000 <= 8,000`) are never trimmed. Path D (`<= 18` launches) applies per-launch serial bounds rather than `maxEstimatedItems`.
- **Bounded Refill & Proactive Deadline Guard (`DEF-QA-S21-001`):** On multi-page post-filtered (`iattr` / `testCaseId`) or Path D scans, the BFF tracks observed page latency and stops refilling **before** starting an unaffordable subsequent upstream page whose estimated latency (`1.2 × max(last, avg)`) plus `350 ms` `T3` post-check reserve exceeds the remaining `12 s` deadline (and gracefully degrades unexpected page `2+` spikes while still triggering `DRAIN_HOLD` and `T3` post-check). Callers receive **`200 OK`** with `totalAccuracy: "partial_coverage"`, `truncationReasons: [..., "deadline_exceeded"]`, `empty_slice_more_available` (if 0 survivors in that slice), and a valid `nextCursor` resuming at the exact uncompleted upstream page. `504 upstream_timeout` is returned only when Page 1 itself exceeds the deadline before completing any upstream page.
- **`search.abortDrainHoldHeavyMs: 8000` (and `abortDrainHoldMs: 3000`):** `service-api:5.15.6` emits **`0` `PQcancel`** signals on client TCP disconnect (`statement_timeout = 0`). At `(2 API, 2 PG)` with `maxLaunches=50, maxEstimatedItems=8000`, measured mid-SQL TCP `RST` residuals are `723–894 ms` (`50L`, 1 background outlier `4,302 ms`) and `1,886–2,249 ms` (`5L = 8,000` dense), staying safely inside `8,000 ms` (`peakPg = 1` across `3` rapid consecutive cancellations).
- **Optional DBA Action — Role-Scoped PostgreSQL `statement_timeout` (outside BFF):** Staging PostgreSQL runs with `statement_timeout = 0` (unlimited) and `work_mem = 4 MB`. For guaranteed server-side termination of runaway queries in production, DBAs may configure a scoped **`statement_timeout` (`15s–30s`)** on `reportportal-api`'s interactive/read query role — **explicitly ensuring batch merge, cleanup, and Flyway migration jobs are excluded** and verifying clean HikariCP connection recovery before enabling.

### 4.3 Monitoring Search Impact on CI Ingestion & Troubleshooting

- **BFF telemetry (`kubectl -n rp-portfolio logs deploy/rp-portfolio`):** Watch structured JSON logs (zero query strings or tokens) for `event: "search_slot_drain_hold"`, `truncationReasons`, `estimatedCoveredItems`, `upstreamCalls`, and `totalAccuracy: "partial_coverage"`.
- **Upstream API/PG health:** Track `reportportal-api` and `reportportal-postgresql` cgroup CPU throttling (`nr_throttled / nr_periods` — target `<= 1%`), PostgreSQL `pg_stat_database.temp_bytes` / `temp_files`, `pg_stat_activity` active cross-launch `SELECT` queries (`<= 1`), and CI test-item ingestion rate / P95 write latency.
- **Quick triage:** Persistent `429 search_busy` → confirm `replicaCount=1` and check for concurrent users exceeding low-concurrency envelope; `409 anchor_filter_*` → verify `qi-all-default-launches` per §3; `504` on Page 1 → check API/PG CPU throttling or narrow time window / add `lattr`; CI ingestion lag → immediately run the `< 30 s` kill switch (§5).

---

## 5. Emergency Kill Switch (`< 30 s`, Zero Code Rebuild)

All switches execute via `helm upgrade --reuse-values` *(wait for explicit pilot authorization before enabling in the first place!)*:

1. **Master off switch — canonical `--set search.enabled=false`** *(disables `/executions/search` & `/executions/facets` → `404 search_feature_disabled` after authz; hides SPA trigger. Precedence is strictly fail-closed: setting explicit `false` on either canonical `search.enabled` or legacy `bff.search.enabled` forces `ENABLE_CROSS_LAUNCH_SEARCH="false"` so neither kill switch can be ignored)*:
   ```bash
   helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
     --reuse-values --set search.enabled=false
   ```
2. **Revoke allowlisted projects without flipping master flag (strict fail-closed = `0` projects):**
   ```bash
   helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
     --reuse-values --set-string search.allowedProjects=""
   ```
3. **Disable tag autocomplete only (manual tag entry continues working):**
   ```bash
   helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
     --reuse-values --set search.facetsEnabled=false
   ```
4. **Tighten blast-radius bounds without disabling search (e.g., if P95 or CI lag spikes):**
   ```bash
   helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
     --reuse-values \
     --set search.maxLaunches=25 \
     --set search.totalDeadlineMs=8000 \
     --set search.abortDrainHoldHeavyMs=10000
   ```
5. **Verify kill switch took effect:**
   - `kubectl rollout status deploy/rp-portfolio -n rp-portfolio --timeout=60s`
   - Authorized `GET /portfolio/api/projects/<project>/executions/search?status=FAILED` → **`404`** with `"error": "search_feature_disabled"`.
   - Unauthorized `GET /portfolio/api/projects/<project>/executions/search?status=FAILED` → **`403`** with `"error": "project_forbidden"` *(authz always runs first)*.
   - `GET /portfolio/api/projects/<project>/overview` → `features.crossLaunchSearchEnabled === false` and `capabilities.crossLaunchSearchEnabled === false`.

---

## 6. Full Rollback to Frozen `v0.5.7` Baseline

If a full chart/image rollback is required:
```bash
# Inspect live Helm history first (recommend passing --history-max 20 on future upgrades)
helm history rp-portfolio -n rp-portfolio

# Option A: when the prior v0.5.7 revision is still present in Helm history
helm rollback rp-portfolio <v0.5.7-revision> -n rp-portfolio --wait --timeout 120s

# Option B: when Helm's default --history-max=10 pruned older revisions (as in kind-rp2607, where Rev 18 was pruned during Stage 2.1)
mkdir -p /tmp/rp-v057 && git archive v0.5.7 deploy/helm/rp-portfolio | tar -x -C /tmp/rp-v057
helm upgrade rp-portfolio /tmp/rp-v057/deploy/helm/rp-portfolio -n rp-portfolio \
  -f /tmp/rp-v057/deploy/helm/rp-portfolio/values.executive.yaml --wait --timeout 120s

# Confirm single healthy pod and baseline /healthz
kubectl get pods -n rp-portfolio -l app.kubernetes.io/name=rp-portfolio
```
*(No database rollback or ReportPortal cleanup is required — the BFF performs zero writes upstream and introduces zero database schema changes or external infrastructure. Leaving `qi-all-default-launches` in ReportPortal is harmless and read-only. Frozen `v0.5.7` tag `bfdc56b` and image `rp-portfolio:0.5.7` `sha256:286fdccb92e1...` remain intact.)*
