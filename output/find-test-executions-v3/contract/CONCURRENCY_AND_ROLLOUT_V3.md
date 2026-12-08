# Operational Protection, Global Concurrency = 1, Cancellation & Rollout Contract (V3)

> **Document ID:** `QI-FTE-V3-OPS-003` · **Version:** `3.0.0-rc2` (Stop Point 1 Finalized Contract — reconciled QA `CON-03`)  
> **Parent Contract:** [BACKEND_CONTRACT_V3.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/BACKEND_CONTRACT_V3.md)  
> **Task Reference:** [REPORTPORTAL_V3_AGENT_HANDOFF.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/REPORTPORTAL_V3_AGENT_HANDOFF.md) lines 89–94 (*运行保护、取消和错误*) & lines 101–107 (*隔离 staging 的发布证据*)  
> **Empirical Motivation:** On the `1 CPU` API / `1 CPU` PostgreSQL `18.6` sandbox at Tier L (`43,200` cases, deep probe `P5` in `PERFORMANCE_BENCHMARK.md:122-132`):
> - Paced **`c = 1`** (`1 rps`): **`6.40%`** CI ingestion throughput drop (**PASS** vs `<= 10%`)
> - Paced **`c = 2`** (`2 rps`): **`27.15%`** CI ingestion throughput drop (**FAIL**)
> - Unthrottled **`c = 5`**: **`92.36%`** CI ingestion throughput drop (**FAIL**)
>
> **Authorization Gate:** STOP POINT 1 ONLY — Read-only Kubernetes & Helm inspections performed; **zero** cluster, database, or production source modifications.  
> **Date:** `2026-12-05`

---

## 1. Verified Baseline Deployment & Cluster Audit (`v0.5.7`)

Read-only inspection of Helm chart `deploy/helm/rp-portfolio` (`Chart.yaml` `0.2.1`, app `0.5.7`) and live `kind-rp2607` cluster (`2026-12-05`):

| Source | Field | Observed Baseline Value | Concurrency / Timeout Risk Found |
|---|---|---|---|
| [deployment.yaml:7-9](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/templates/deployment.yaml#L7-L9) | `spec.strategy` | **OMITTED** | Kubernetes `apps/v1` defaults to `RollingUpdate` (`maxSurge: 25%` → rounds up to **1**, `maxUnavailable: 25%` → **0**). Confirmed live via `kubectl get deploy`: `rp-portfolio` runs **`RollingUpdate` `25% / 25%`**! **During every Helm upgrade/rollout, Kubernetes spawns a 2nd `Ready` pod before terminating the old pod — silently doubling global upstream search concurrency from `1` to `2` (`27.15%` ingestion drop!).** |
| [deployment.yaml:8](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/templates/deployment.yaml#L8) & [values.yaml:1](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/values.yaml#L1) | `replicaCount` | `1` *(no chart validation guard)* | Nothing prevents `helm upgrade --set replicaCount=2` or `kubectl scale --replicas=2`, which breaks single-process `c = 1` enforcement. |
| [deployment.yaml:19, 31](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/templates/deployment.yaml#L19-L31) | `automountServiceAccountToken`, `readOnlyRootFilesystem` | `false`, `true` | Strong least-privilege posture. Means in-process pods have **no** Kubernetes API access unless explicitly granted for an optional future `Lease` coordinator. |
| [deployment.yaml](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/templates/deployment.yaml) | `terminationGracePeriodSeconds` | Omitted (live K8s default: `30s`) | [bff/src/index.ts:80-84](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/index.ts#L80-L84) calls `server.close(() => process.exit(0))` without explicitly rejecting new searches during shutdown or draining active upstream requests first. |
| [values.yaml:29](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/values.yaml#L29) & [values.executive.yaml:19](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/values.executive.yaml#L19) | `upstream.timeoutMs` (`RP_TIMEOUT_MS`) | **`8000`** *(live pod env confirmed `RP_TIMEOUT_MS=8000`!)* | **Discrepancy:** V3 handoff L92 specifies **single upstream request `10,000 ms`**, and [bff/src/index.ts:39](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/index.ts#L39) defaults to `10_000`, yet `values.yaml` & `values.executive.yaml` override it to `8000` and [values.pilot.example.yaml:18](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/values.pilot.example.yaml#L18) overrides it to **`5000`**! Search requests MUST use dedicated `SEARCH_UPSTREAM_TIMEOUT_MS=10000` (clamped to remaining `12,000 ms` total search deadline) so search isn't prematurely cut off at `5s`/`8s` while leaving existing L1/L2 values intact (or raising `values.yaml` explicitly). |
| [values.yaml:39-45](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/values.yaml#L39-L45) | Container `resources` | req `50m`/`96Mi`, lim `250m`/`256Mi` | Bounds in-memory `SearchSession` & Path D lookahead buffers (must stay well under `~40 MiB` total). |
| Live `rp-traefik` (`v3.7.14`) | `entryPoints.web.transport.respondingTimeouts` | `readtimeout=120s`, `writetimeout=120s`, `idletimeout=120s`; `--accesslog` **off** | Ingress timeouts comfortably exceed `12 s` search deadline (zero premature `504` from Traefik). Access logging currently disabled on staging; see `BACKEND_CONTRACT_V3.md §9.3` for production query-string redaction! |
| Live `configmap/reportportal-postgresql` (`postgres:18.6`) | `postgresql.conf` | **`statement_timeout` NOT SET** *(PG default `0` = unlimited!)*; `log_statement='none'`; `max_connections=100`; `1 CPU / 1 GiB` | **CRITICAL:** Neither `service-api@5.15.6` `TestItemRepositoryCustomImpl.findByFilter` (`API_CAPABILITY_MATRIX.md:50`) nor `postgresql.conf` enforces a SQL query timeout! Aborted HTTP connections may leave queries running on PostgreSQL until verified (§5). |
| Live `reportportal-api` (`5.15.6`) | Non-secret logging env | `RP_REQUESTLOGGING=false`, `LOGGING_LEVEL_ORG_HIBERNATE_SQL=info` | Raw query strings / SQL bind params not logged in staging API pod. |

---

## 2. Maintaining True Global Upstream Concurrency = `1`

The V3 contract enforces **`global_active_search_upstream_requests <= 1`** across:
- **ALL** enabled `rp-portfolio` pods / instances targeting the same ReportPortal instance
- **BOTH** Strategy A+ AND Path D bounded fallback (Path D holds the single slot for its full duration and executes per-launch `GET /item` calls **strictly serially, `c = 1`**)
- **ALL** uncached `/executions/facets` upstream autocomplete calls (which invoke un-`LIMIT`-ed RP SQL at `ItemAttributeRepositoryCustomImpl.java:99-160`)
- **ALL** Kubernetes deployments, ConfigMap reloads, image upgrades, and pod restarts!

### 2.1 Four-Layer Enforcement Architecture (Zero External Dependencies)

1. **Layer 1 — Helm Chart Template Guard (`single-pod` coordination mode, default):**
   - Add `bff.search.coordinationMode: "single-pod"` (default).
   - Render-time hard failure in `deployment.yaml` preventing accidental multi-replica rollout without a shared coordinator:
     ```yaml
     {{- if and .Values.bff.search.enabled (eq .Values.bff.search.coordinationMode "single-pod") (gt (int .Values.replicaCount) 1) }}
     {{- fail "bff.search.enabled=true with coordinationMode=single-pod requires replicaCount <= 1 to guarantee global upstream search concurrency = 1." }}
     {{- end }}
     ```
2. **Layer 2 — Non-Overlapping Deployment Strategy (`Recreate`):**
   - When `bff.search.enabled` is `true` and `coordinationMode == "single-pod"`, `deployment.yaml` MUST render:
     ```yaml
     strategy:
       type: Recreate
     ```
     *(Equivalent alternative: `RollingUpdate` with `maxSurge: 0, maxUnavailable: 1`. **`Recreate` is preferred** because Kubernetes explicitly waits until all existing pods finish terminating before creating the replacement pod, eliminating any transient 2-pod overlap!)*
   - **Trade-off (documented honestly):** During an image or ConfigMap upgrade, `/portfolio` experiences a brief **`~5–15 s` unavailability window** while the old pod terminates and the new pod passes `readinessProbe` (`initialDelaySeconds: 3`, `periodSeconds: 5`). For an internal QA discovery/governance add-on protecting a single-CPU production CI ingestion DB, a `~10 s` maintenance-window restart gap is far safer than risking `c = 2` (`27.15%` ingestion degradation) or adding Redis.
   - **Graceful Shutdown Hook (`bff/src/index.ts:80-84`, `terminationGracePeriodSeconds: 30`):**
     On `SIGTERM`:
     1. Set `shuttingDown = true` → `/portfolio/healthz` (readiness) immediately returns `503` and new `/executions/search` requests immediately return `503` (or `429 search_busy` with `Retry-After: 5`).
     2. If a search slot is currently `ACTIVE`, abort `activeSearchController` (or wait up to **`15,000 ms`** for the single in-flight upstream HTTP response to settle cleanly so PostgreSQL finishes before the new pod ever starts!).
     3. Wait out any remaining `DRAIN_HOLD` (`<= 3,000 ms`, well inside `30 s` `terminationGracePeriodSeconds`) before calling `process.exit(0)`.
     4. Call `server.close()`. Because `Recreate` waits for pod exit, the new pod **cannot** issue a search until the old pod's upstream call has completed or drained!
3. **Layer 3 — In-Process Non-Blocking Global Semaphore (`SearchConcurrencyGate`):**
   - One process-wide singleton shared by `/executions/search` (Strategy A+ & Path D) and uncached `/executions/facets`.
   - `MAX_CONCURRENT_SEARCHES = 1`, **`QUEUE_MAX = 0` (strictly non-blocking `tryAcquire()`, NO wait queue!)**.
     - *Why changed from V2's `queueMax = 3` (`QUERY_CONTRACT.md:229`):* A queued request would silently burn part of its `12,000 ms` total wall-clock deadline waiting for the predecessor, pile up open sockets, and amplify timeout cascades. Immediate fail-fast **`429 search_busy` + `Retry-After: 2`** (client retries with `0–400 ms` jitter only on user click or explicit countdown) keeps latency bounded and honest.
   - Startup assertion: process reads `SEARCH_MAX_CONCURRENT` (default `1`); if set `< 1` fail fast on startup; any value `> 1` requires explicit `SEARCH_ALLOW_UNVERIFIED_CONCURRENCY=true` opt-in + warning log (never silently accepted!).
4. **Layer 4 — Out-of-Band Multi-Pod / Multi-Release Operational Guard:**
   - **What if an operator bypasses Helm and runs `kubectl scale deploy rp-portfolio --replicas=2`?**
     With `automountServiceAccountToken: false`, an in-memory Node process **cannot** discover or coordinate with a sibling pod. Mitigations:
     - GitOps / RBAC / admission policy (Kyverno/OPA Gatekeeper if cluster supports) disallowing `replicas > 1` on `rp-portfolio` while `SEARCH_COORDINATION_MODE=single-pod`.
     - Forbidden topology: deploying **two separate Helm releases** of `rp-portfolio` with `bff.search.enabled=true` pointing at the same `RP_UPSTREAM_URL`.
     - Automated rollout verification proof (required at Stop Point 2 staging gate): watch `kubectl get pods -n rp-portfolio -l app.kubernetes.io/name=rp-portfolio -w` during a real `helm upgrade` and assert `max(simultaneous Running+Terminating pods) <= 1` AND observe upstream API never handles `> 1` concurrent search request!
   - **Evaluated Future Option (`replicas > 1` / Zero-Downtime Rollouts — Post-MVP v1.1):** If a future production environment mandates `replicas >= 2` or zero-downtime `RollingUpdate`, introduce a shared Kubernetes `coordination.k8s.io/v1` `Lease` lock (requires opt-in `ServiceAccount` + single-namespace `Lease` RBAC, still zero Redis/DB!) or external coordinator, setting `coordinationMode: "k8s-lease"`. Explicitly out of V3 MVP scope to avoid new RBAC/infrastructure complexity.

---

## 3. Exact Middleware & Request Execution Order

```mermaid
sequenceDiagram
    autonumber
    participant Client as Browser / SPA
    participant BFF as Portfolio BFF (/executions/search)
    participant RP as ReportPortal service-api
    participant Gate as Global SearchConcurrencyGate (c=1)

    Client->>BFF: GET /executions/search?... (Authorization: Bearer)
    Note over BFF: Start total deadline timer (12,000 ms from receipt)
    BFF->>BFF: 1. Method check (GET/HEAD -> else 405)
    BFF->>BFF: 2. Extract Bearer token (missing -> 401)
    BFF->>BFF: 3. Validate :project slug regex (invalid -> 400)
    BFF->>RP: 4. authorizeProjectViewer: GET /api/users (timeout <= min(3s, remaining))
    RP-->>BFF: 200 user + userRole + assignedProjects (else 401/403 project_forbidden)
    Note over BFF: Compute effectiveAuthScopeKey (incl. userRole & projectRole!)
    BFF->>BFF: 5. Feature flag & project allowlist check (disabled -> 404 search_feature_disabled)
    BFF->>BFF: 6. Strict param whitelist, tag grammar, bounds & empty-text rule (else 400)
    BFF->>BFF: 7. If cursor: lookup session, check viewer/project (410), role (409), criteria hash (400)
    BFF->>Gate: 8. tryAcquire() [non-blocking, queue=0]
    alt Slot is ACTIVE or DRAIN_HOLD
        Gate-->>BFF: denied (retryAfterSeconds = default 2)
        BFF-->>Client: 429 search_busy + Retry-After + private, no-store
    else Slot acquired (ACTIVE)
        BFF->>RP: 9. Pre-use anchor filter re-validation: GET /v1/{p}/filter[/{id}]
        Note over BFF: Modified -> 409; Deleted -> 409; Recreated -> 409; Never-configured/OPERATOR -> Path D
        BFF->>RP: 10. Bounded upstream query (Strategy A+ OR serial Path D, per-call <= min(10s, remaining))
        RP-->>BFF: 200 JSON (or abort/timeout/error)
        BFF->>Gate: 11. release(completedCleanly ? IDLE : DRAIN_HOLD)
        BFF-->>Client: 12. 200 DTO (or structured error) + redacted stdout log
    end
```

### Why Authorization & Validation MUST Precede Semaphore Acquisition
- **Prevents unauthenticated/unauthorized slot starvation (DoS):** If `tryAcquire()` ran before `authorizeProjectViewer` or param validation, a single unauthenticated script or a user spamming invalid `?scenarioName=a` requests could pin the single global search slot or push valid users into `429`.
- **Prevents leaked state to unauthorized callers:** An unassigned user or expired token ALWAYS receives `401` / `403 project_forbidden`, never `429 search_busy` (which would leak whether authorized users are actively searching!).
- **Honest note on `GET /api/users` overhead:** Running `authorizeProjectViewer` first executes one lightweight `GET /api/users` call per request (even when Step 8 returns `429`). During `c = 1` normal use (`429 < 5%`), this adds negligible overhead (`~5–15 ms`, primary-key user lookup). To prevent a retry storm from flooding `GET /api/users`:
  - Frontend **MUST** honor `Retry-After` (default `2 s`) plus random jitter (`0–400 ms`) and disable the Search button during cooldown (no tight auto-retry loops!).
  - Production Ingress may attach a generous per-IP/session burst rate limit (e.g. `10 req/s` burst) as outer edge hygiene.
- **Note on `GET /items/:itemId/evidence`:** Executes Steps 1–4 (`authorizeProjectViewer`), validates `itemId`/`launchId`/`mode`, and runs directly **without** acquiring the cross-launch search slot (it performs only 3–4 PK/single-item reads and is strictly user-initiated on-demand).

---

## 4. Timeouts, Cancellation (`AbortSignal`) & Unconfirmed Upstream Drain

### 4.1 Deadline Hierarchy (Strict Clamping)
| Layer | Limit | Behavior on Expiry |
|---|---|---|
| **Authz `GET /api/users`** | `min(3,000 ms, remainingDeadline)` | Returns `504 upstream_timeout` without acquiring search slot. |
| **Single upstream HTTP call** (`SEARCH_UPSTREAM_TIMEOUT_MS`) | **`10,000 ms`** *(explicitly clamped to `min(10_000, remainingSearchDeadlineMs)`!)* | Aborts `fetch()` via per-call `AbortController`; never allows a single call to overrun the 12 s envelope. |
| **Total BFF search deadline** (`SEARCH_TOTAL_DEADLINE_MS`) | **`12,000 ms`** from HTTP request receipt (`startedMs`) | Covers authz + anchor filter check + Step 1 `GET /launch` + horizon probe + Step 2 multi-page post-filter refill loop + optional post-check **OR** entire Path D serial loop! |
| **Frontend `HttpProjectQualityApi` search timeout** | **`15,000 ms`** (`prototype/src/project/api.ts:155` default is `25_000 ms`; override per-call for search!) | Slightly above BFF's `12 s` so the BFF's structured `504 upstream_timeout` JSON reaches the UI cleanly instead of a generic client abort. |
| **Frontend slow-query visual indicator** | `2,000 ms` | Non-blocking informational hint only; never cancels automatically. |

### 4.2 Client Cancellation Triggers (`AbortSignal` Propagation)
Every one of these frontend events **MUST** call `searchAbortRef.current?.abort()` and increment the monotonic `searchEpoch` counter (guaranteeing stale late responses can **NEVER** overwrite newer state!):
1. User clicks **Cancel** button during active search or pagination.
2. User closes search surface (Close button, `Esc`, backdrop click) while request is in flight.
3. User submits a **new search** or changes page/sort while a prior request is in flight.
4. User **switches active project** (`switchProjectSafely`, `ProjectApp.tsx:243-295`, or RP parent iframe route change).
5. Session hits **`401 unauthorized`** or **`403 project_forbidden`**.
6. Component unmount / browser tab navigation.

On the BFF side ([bff/src/server.ts:266-270](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/server.ts#L266-L270)):
`res.on('close', () => { if (!res.writableEnded) reqAbort.abort(); })` propagates `reqAbort.signal` straight into `ReportPortalClient` (`rpClient.ts:194-207`) and aborts any remaining pages in the Strategy A+ / Path D loop immediately.

### 4.3 Critical Edge Case: Client Abort While Upstream / PostgreSQL Query Is Still Running

Closing the BFF → `reportportal-api` TCP socket **does NOT prove PostgreSQL stopped executing the SQL statement** (`BENCH-18`, `PERFORMANCE_BENCHMARK.md:198-199`). Releasing the single global semaphore instantaneously on client abort would allow rapid `Search → Cancel → Search → Cancel` spamming to stack multiple concurrent heavy SQL scans (`c >= 2..5` → **`27%–92%` ingestion drop!**).

Therefore `SearchConcurrencyGate` implements a **3-state machine with mandatory `DRAIN_HOLD`**:

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> ACTIVE: "tryAcquire() succeeds"
    ACTIVE --> IDLE: "Upstream HTTP completed cleanly (2xx/4xx/5xx)"
    ACTIVE --> DRAIN_HOLD: "Aborted mid-flight (client 499 / 10s call timeout / 12s deadline)"
    ACTIVE --> ACTIVE: "New request -> 429 search_busy (Retry-After: 2)"
    DRAIN_HOLD --> DRAIN_HOLD: "New request -> 429 search_busy (Retry-After: ceil(rem/1000))"
    DRAIN_HOLD --> IDLE: "Hold timer expires (log unknown_drain)"
```

**Exact `DRAIN_HOLD` Rules:**
- **Clean upstream finish:** If the upstream HTTP response headers & body completed (or failed instantly with TCP `ECONNREFUSED` before reaching PostgreSQL), release `ACTIVE → IDLE` immediately (`drainOutcome: 'confirmed_http_complete'`).
- **Mid-flight abort / timeout while upstream call awaiting headers/body:**
  - Transition immediately `ACTIVE → DRAIN_HOLD` for **`holdMs = ABORT_DRAIN_HOLD_MS`**.
  - Default **`ABORT_DRAIN_HOLD_MS = 3,000 ms`** *(configurable `0..15,000 ms` via Helm/env without code rebuild!)*.
  - Special tuning for heavy `iattr` (`HAVING`) timeouts: if the aborted request timed out at `>= 8,000 ms` (or had `iattr` active), optionally apply **`ABORT_DRAIN_HOLD_HEAVY_MS = 5,000 ms`** (default `5,000 ms`, configurable `0..15,000 ms`).
  - During `DRAIN_HOLD`, all incoming `tryAcquire()` calls return `429 search_busy` with `Retry-After: Math.max(1, Math.ceil(remainingHoldMs / 1000))`.
  - **Emit privacy-safe telemetry (zero query text!):**
    - Structured log: `{ event: 'search_slot_drain_hold', drainOutcome: 'unknown_drain', abortCause: 'client_disconnect' | 'upstream_timeout' | 'deadline_exceeded', holdMs, elapsedUpstreamMs, executionMode, hadIattr }`
    - Counter: `qi_search_unknown_drain_total{abort_cause=...,had_iattr=...}`
  - **Honest Limit Declaration:** Because the BFF operates strictly read-only over HTTP with **zero direct PostgreSQL credentials or `pg_cancel_backend` access**, expiry of `DRAIN_HOLD` does **NOT** guarantee a runaway SQL query has exited PostgreSQL. It strictly rate-limits overlapping orphaned queries and provides an observable window; **true guaranteed termination inside PostgreSQL requires a database/JDBC `statement_timeout`** (§5).

---

## 5. Independent PostgreSQL Query Cancellation & `statement_timeout` Verification Plan (Staging Gate)

Read-only inspection of `configmap/reportportal-postgresql` (`2026-12-05`) confirmed `postgresql.conf` does **NOT** set `statement_timeout` (PostgreSQL `18.6` default is `0` = unlimited). In **Stage 2 (post-implementation isolated staging verification, using DBA / read-only staging observability — NOT inside the BFF!)**, execute and record evidence for:

1. **Baseline PG Timeout Inspection (read-only SQL via authorized staging admin session):**
   - `SHOW statement_timeout;`
   - `SHOW idle_in_transaction_session_timeout;`
   - `SHOW lock_timeout;`
   - Check per-database / per-role overrides (`SELECT rolname, rolconfig FROM pg_roles WHERE rolconfig IS NOT NULL;`).
   - Record exact live values (verify whether default `0` applies to `reportportal-api`'s DB role!).
2. **Client-Disconnect Cancellation Probe (on isolated `qi-fte-poc` or staging synthetic dense launch):**
   - Trigger a measurable Strategy A+ `BENCH-07`-style `iattr` query (`~2–5 s` execution time on dense dataset) through `GET /portfolio/api/projects/:p/executions/search`.
   - Abort the client HTTP request at **`t = 250 ms`** (simulating `Cancel` click / tab close).
   - Concurrently poll `pg_stat_activity` every `100 ms` (`SELECT pid, state, wait_event_type, wait_event, now() - query_start AS elapsed, left(query, 80) FROM pg_stat_activity WHERE state = 'active' AND query ILIKE '%test_item%';` — **redact any query literals before archiving evidence!**).
   - **Record two observations:**
     - (a) Does `service-api@5.15.6` / Tomcat / JDBC propagate HTTP disconnect into `PQcancel` (`pg_stat_activity` query terminates immediately with `ERROR: canceling statement due to user request`), **OR** does PostgreSQL run the SQL all the way to completion (`2–5 s`) after the client disconnected?
     - (b) Record observed residual runtime `T_residual_ms` after disconnect.
3. **Calibration Decision Matrix Based on Staging Evidence:**
   - **If PG cancels immediately (`T_residual_ms < 500 ms`):** `ABORT_DRAIN_HOLD_MS` may safely remain `1,000–3,000 ms`.
   - **If PG runs to completion after disconnect (expected default for Spring Boot blocking JDBC + Tomcat!) AND `statement_timeout = 0`:**
     - Flag as explicit **Stop Point 2 finding** for DBA / user review!
     - Tune `ABORT_DRAIN_HOLD_MS` `>= P95(T_residual_ms)` (e.g. `5,000–10,000 ms`), **AND**
     - Recommend (outside BFF code, via staging/prod ops config) setting `statement_timeout` on `reportportal-api`'s read queries or PostgreSQL role (e.g., `15s–30s`, ensuring ReportPortal batch merge/cleanup/migration jobs are unaffected!). Re-test forced timeout to verify clean PG cancellation & zero stuck connections in HikariCP.
4. **Concurrent CI Ingestion Soak (`>= 60 s` repeated per arm, Handoff L105–106):**
   - Arm A (baseline): realistic CI reporting stream for `>= 60 s` (no searches), repeated `>= 2` runs.
   - Arm B (single-concurrency search): identical CI reporting stream + continuous search/paging/detail/cancel mix under `c = 1` for `>= 60 s`, repeated `>= 2` runs.
   - Measure: confirmed written items (with readback/ack), throughput delta (`<= 10%` pass gate), `429` rate under normal load (`< 5%` pass gate), Tier L first-page P95 (`<= 3 s`), complex query P95 (`<= 8 s`), `qi_search_unknown_drain_total`, and PostgreSQL `pg_stat_activity` peak active search queries (`<= 1` normal; report any transient overlap on abort!).

---

## 6. Feature Flag, Pilot Rollout Switch & Kill-Switch Design

Every safety bound is externalized as environment variables populated from Helm `values.yaml` (hashed into `checksum/config` or Deployment `env` — **tunable and kill-switchable via `helm upgrade --reuse-values` with ZERO code rebuild!**):

| Helm Path (`values.yaml`) | BFF Env Var | Default (Safe Shipped) | Pilot Value | Allowed Range / Effect |
|---|---|---:|---:|---|
| `bff.search.enabled` | `ENABLE_CROSS_LAUNCH_SEARCH` | **`false`** | `true` | **Master kill switch.** When `false`, `/executions/search` & `/executions/facets` return `404 search_feature_disabled` (after authz), UI hides cross-launch trigger cleanly, and `deployment.yaml` may remain standard if desired. |
| `bff.search.allowedProjects` | `SEARCH_ALLOWED_PROJECTS` | **`""` *(fail-closed: 0 projects allowed!)*** | `"qi-fte-poc"` → `"clearing"` | **Strict fail-closed allowlist.** Empty/whitespace `""` enables **0 projects** even when `ENABLE_CROSS_LAUNCH_SEARCH=true` (misconfiguration can never accidentally expose all projects!). Supply an explicit CSV of exact case-sensitive project slugs for pilot (e.g. `"qi-fte-poc,clearing"`), or explicit **`"*"`** at GA to permit all viewer-assigned projects (still gated by per-request `authorizeProjectViewer`). Any unlisted project returns `404 search_feature_disabled`. |
| `bff.search.coordinationMode` | `SEARCH_COORDINATION_MODE` | `"single-pod"` | `"single-pod"` | Triggers Helm `fail` guard if `replicaCount > 1` and forces `strategy.type: Recreate`. |
| `bff.search.maxConcurrent` | `SEARCH_MAX_CONCURRENT` | **`1`** | `1` | Tightest safe setting. `> 1` rejected at startup unless `SEARCH_ALLOW_UNVERIFIED_CONCURRENCY=true` (re-requires staging soak!). |
| `bff.search.retryAfterSeconds` | `SEARCH_RETRY_AFTER_SECONDS` | **`2`** | `2` | Default `Retry-After` header on `429 search_busy`. |
| `bff.search.upstreamTimeoutMs` | `SEARCH_UPSTREAM_TIMEOUT_MS` | **`10000`** | `10000` | Single upstream HTTP request timeout (ms); independent of legacy `upstream.timeoutMs` (`8000` / `5000`). |
| `bff.search.totalDeadlineMs` | `SEARCH_TOTAL_DEADLINE_MS` | **`12000`** | `12000` | Total wall-clock search deadline (ms). Can be **tightened** (e.g. `8000`) without rebuild. |
| `bff.search.abortDrainHoldMs` | `SEARCH_ABORT_DRAIN_HOLD_MS` | **`3000`** | `3000` | `DRAIN_HOLD` window after mid-flight abort (`0..15000`). |
| `bff.search.abortDrainHoldHeavyMs` | `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS` | **`5000`** | `5000` | `DRAIN_HOLD` window after `iattr` / `>= 8s` timeout (`0..15000`). |
| `bff.search.maxLaunches` | `SEARCH_MAX_LAUNCHES` | **`200`** | `200` *(or `100` if dense)* | Can be **tightened** (e.g. `50`–`100`) per staging evidence without rebuild; raising `> 200` requires re-verification! |
| `bff.search.anchorHorizonLimit` | `SEARCH_ANCHOR_HORIZON_LIMIT` | **`2000`** | `2000` | Passed as `launchesLimit` on Strategy A+. |
| `bff.search.maxUpstreamUrlBytes` | `SEARCH_MAX_UPSTREAM_URL_BYTES` | **`4096`** | `4096` | Hard encoded ASCII byte ceiling. |
| `bff.search.pathDMaxLaunches` | `SEARCH_PATH_D_MAX_LAUNCHES` | **`18`** | `18` | Hard serial Path D cap (`1..18`). |
| `bff.search.maxScanPages` | `SEARCH_MAX_SCAN_PAGES` | **`5`** | `5` | Strategy A+ post-filter refill pages per request (`1..10`). |
| `bff.search.maxScanRows` | `SEARCH_MAX_SCAN_ROWS` | **`500`** | `500` | Strategy A+ raw rows scanned per request (`50..1000`). |
| `bff.search.anchorFilterName` | `SEARCH_ANCHOR_FILTER_NAME` | `"qi-all-default-launches"` | `"qi-all-default-launches"` | Exact case-sensitive name of pre-provisioned anchor Saved Filter. |
| `bff.search.anchorPostCheck` | `SEARCH_ANCHOR_POSTCHECK` | **`true`** | `true` | Enables `T3` post-use `GET /filter/{id}` check (`~15–20 ms`) to catch non-reverted TOCTOU edits. |
| `bff.search.facetsEnabled` | `SEARCH_FACETS_ENABLED` | **`true`** | `true` | Independent kill switch for `/executions/facets` if autocomplete ever pressures DB (manual input continues unaffected!). |
| `bff.search.sessionTtlMs` | `SEARCH_SESSION_TTL_MS` | **`300000`** | `300000` | Sliding continuation cursor TTL (`5 min`; hard max `15 min`). |
| `portfolio.searchAnchorFilters` | *(in `streams.yaml`)* | `{}` | `{ clearing: { expected: true } }` | Declarative registry distinguishing `configured_filter_deleted` (`409`) from `never_configured` (Path D) across pod restarts! |

### Emergency Kill-Switch Procedure (`< 30 s`, Zero Code Change)
1. **Disable immediately:** `helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values --set bff.search.enabled=false`
2. **Tighten caps without disabling (e.g. if dense project spikes P95):** `--set bff.search.maxLaunches=100 --set bff.search.abortDrainHoldMs=8000`
3. **Disable autocomplete only:** `--set bff.search.facetsEnabled=false`
4. **UI Capability Discovery:** Add a non-sensitive boolean `features.crossLaunchSearchEnabled: boolean` (computed per `:project` against `ENABLE_CROSS_LAUNCH_SEARCH` + `SEARCH_ALLOWED_PROJECTS`) onto `ProjectOverviewDto` so the SPA hides/shows the cross-launch entry point immediately with zero extra probe requests!

### Staged Rollout Sequence (All Gated by Explicit Human Approval)
1. **Stop Point 1 (NOW):** Contract + V3 prototypes + QA test plan + UX walk-through → pause for explicit user confirmation.
2. **Stage 2 (Implementation + Isolated Staging):** Build `bff/` + `prototype/` + Helm updates, pass Vitest/typecheck/build, run full staging evidence suite (real non-admin roles, reconciliation, `>= 60 s` CI soak, PG cancel/timeout check, `Recreate` rollout concurrency proof) → pause at **Stop Point 2** for explicit user confirmation.
3. **Stage 3 (Controlled Pilot):** Enable `bff.search.enabled=true` on **1 explicitly allowlisted pilot project** (`maxLaunches=200` or tighter per Stage 2 evidence, `maxConcurrent=1`, `anchorPostCheck=true`). Monitor `429` rate (`< 5%` alert), P95 latency, `qi_search_unknown_drain_total`, `409` anchor-tampering events, and CI reporting latency.
4. **Stage 4 (Broader Rollout):** Expand `allowedProjects` progressively after clean pilot observation; expanding any bound (`maxConcurrent > 1`, `maxLaunches > 200`, or enabling gated sorts `startTime_asc`/`name_*`/`status_*`) requires **separate staging re-verification**.
