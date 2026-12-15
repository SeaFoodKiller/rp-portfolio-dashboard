# Quality Intelligence Suite V1.2 — Current Release (`0.6.2`)

> **Authoritative Release Guide for Deployment & Offline Packaging.**  
> **Release Tag:** **`v0.6.2`** (`2026-12-15`, patch release on top of frozen `v0.6.0` operating envelope)  
> **Default Feature Posture:** Cross-Launch Execution Search (`Find Test Executions MVP`) ships **STRICTLY DISABLED BY DEFAULT** (`search.enabled=false`, `search.allowedProjects=""`). **Active-project Pilot Activation requires separate explicit project allowlist authorization.**  
> **Preserved Prior Releases / Rollback Baselines:** **`v0.6.0`** (annotated tag `v0.6.0`, commit `6889e91844e331526b5c0510e2053eb4d6cdccef`, Helm Chart `0.3.0`, local image `rp-portfolio:0.6.0`) · **`v0.5.7`** (annotated tag `v0.5.7`, commit `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`, Helm Chart `0.2.1`, local image `rp-portfolio:0.5.7`, `sha256:286fdccb92e1fa177eef10410a0f980c62dfa4a6951727e007c6bb9ecef09171`).  
> Machine-readable counterpart: [RELEASE_MANIFEST.json](RELEASE_MANIFEST.json) · Ops Runbook: [ANCHOR_FILTER_RUNBOOK.md](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md) · Chinese Ops Manual: [docs/PORTFOLIO_DASHBOARD_MANUAL.md](docs/PORTFOLIO_DASHBOARD_MANUAL.md).

---

## 1. Current Product Version & Release Notes (`0.6.2`)

| Field | Value |
|---|---|
| **Product Release** | Quality Intelligence Suite **V1.2** — Round 2 UX/Defect Patch & Navigation Continuity (`0.6.2`, Cross-Launch Search Default-Off) |
| **Application Version** | **`0.6.2`** |
| **Helm Chart** | `rp-portfolio` version **`0.3.2`** (`appVersion: "0.6.2"`) |
| **Container Image** | `rp-portfolio:0.6.2` (`sha256:a038103b55c5...`, local Docker + `kind-rp2607` store `sha256:d31d9479e9e4...`) |
| **REMOTE Plugin Manifest** | `portfolio-overview` (`Quality Intelligence`), version **`0.6.2`** |
| **Source Branch / Tag** | `v1.1-product-craft` / annotated tag **`v0.6.2`** |
| **Preserved Rollback Baselines** | **`0.6.0`** (`6889e91`, Chart `0.3.0`) · **`0.5.7`** (`bfdc56b`, Chart `0.2.1`) |
| **Tested ReportPortal Target** | ReportPortal **`26.0.7`** (`service-api` & `service-ui` **`5.15.6`**, `service-authorization` **`5.15.2`**, `postgres:18.6`) |
| **Supported Locales** | `en` (`en-GB`), `zh-CN` (`zh-CN`), `zh-TW` (`zh-HK`, Hong Kong FinTech register) — `1,583` synced keys each |

### What Changed Since `0.6.0` (`0.6.1` + `0.6.2`)

1. **Round 2 Defect Fixes (3/3 verified):**
   - **Run Compare interrupted classification (`F2`/`F3`):** Dedicated non-matrix `interrupted_outcome` category (`bff/src/project/reconcile.ts`, `CompareWorkspace.tsx`), duration delta withheld, 100% case reconciliation (`matrix + interrupted + unobserved = total`), never labeled Persistent.
   - **Evidence drawer local timestamps (`J5`/`N1`):** Shared `formatLogTimestamp` + `formatEvidenceLogsText` for identical local displayed/copied times, cross-timezone midnight rollover dates, canonical UTC ISO-8601 hover tooltip, and graceful missing-timestamp fallback.
   - **Overview diagnostic track (`F1`/`J1`):** Non-overlapping SVG rail dots paired with wrapping HTML `.pj-diag-tray`, consecutive missing dates grouped into expandable pickers (`diagnosticTrack.ts`), and Overview Interrupted card targeting the newest interrupted run.
2. **Round 2 UX Improvements (5/5 verified):**
   - **Logs-first evidence drawer:** Error summary, logs, and native ReportPortal link placed above Cohort Execution History (10-run default with expand/collapse toggle).
   - **Case-to-case drawer navigation:** Prev/Next + `J`/`K` shortcuts (ignoring editable inputs), monotonic stale-response guard, and `Esc` focus restoration to the active row.
   - **Direct `To Investigate` failures deep link:** Portfolio-to-Failures links pre-filtered to `TO_INVESTIGATE` for exact `(project, scope, anchor)` with fail-closed `unavailable-anchor-banner` and hash `base`/`cand` Compare sync.
   - **Navigation-bound Portfolio return continuity (`0.6.2`):** Unique `navId` anchored in `history.state` + bounded `sessionStorage` map (`portfolioReturn.ts`, `route.ts`, `overview.tsx`, `StreamView.tsx`, `ProjectChrome.tsx`, `ProjectApp.tsx`, `OverviewView.tsx`, `App.tsx`) restoring exact Portfolio view, global scope, table filters, grouping, sort, ordered rows, `scrollY`, and source control focus across direct TI, Project details panel, and two-hop `Stream detail → Investigate` via both the in-app `Portfolio` link and step-by-step Browser Back (surviving `PortfolioApp` unmount/remount, never reusing stale or consumed records including same-project stream switches), backed by repeatable real-browser regression (`prototype/scripts/verify-portfolio-return.mjs`).
   - **Portfolio Streams comparison enhancements:** Table-only `Not counted` filter leaving global KPIs invariant and shared-zero-point diverging change bars with explicit `0.0 pp` markers and distinct exclusion patterns.

### What Changed Since `0.5.7` (`0.6.0` V1.2 Baseline)

This release adds an opt-in, bounded, lightweight **Cross-Launch Test Execution Search (`Find Test Executions`)** utility to Project Quality Intelligence on top of existing ReportPortal Community REST APIs (read-only Option B; zero ReportPortal core or database modifications; zero regression to `v0.5.7` Portfolio Overview or Project Quality workspaces). It is **not** intended to reproduce the full capabilities of ReportPortal Premium Test Executions.

1. **Cross-Launch Execution Search Modal & Continuous Investigation UI (`prototype/src/project/`):**
   - Lazy-loaded `ExecutionSearchModal` + `SearchEvidencePane` (`~30.1 kB` gzip JS + `9.1 kB` gzip CSS; **`0` bytes fetched** when the feature flag is off).
   - Combines cohesive inline search/filter controls (separated Launch-level and Case-level criteria, bounded tag autocomplete, explicit time-window controls, compound `OR` Status & Defect selection) with a persistent Split View / overlay execution inspector supporting continuous investigation across multiple records without losing pagination or search state.
   - Sandboxed ReportPortal `5.15.6` embedded iframe compatible (zero `<form>` / `type="submit"` tags; works inside RP's `sandbox="allow-same-origin allow-scripts allow-popups"`).
   - Honest coverage badges (`Complete`, `Exact within bounds`, `Upper bound`, `Partial coverage`), estimated item-budget banner (`fte-item-budget-banner`), retryable `429` countdown banner, explicit `409` Anchor Filter opt-in fallback to Path D, and bounded local-timezone log preview (`20` newest entries, `8 KiB`/entry, `64 KiB` total) with native ReportPortal deep links.
2. **Read-Only BFF Search Orchestrator (`bff/src/search/`):**
   - Three read-only endpoints under `/portfolio/api/projects/:project/`: `executions/search` (Strategy A+ & Path D serial k-way merge), `executions/facets` (bounded separated Launch/Case suggestions), and `items/:itemId/evidence?mode=search_preview` (fast 3–4 call preview).
   - Strict security & authorization order: per-request `GET /api/users` runs **first** before feature flag, input validation, session lookup, facet cache, or concurrency slot acquisition; strict `Cache-Control: private, no-store`, `Vary: Authorization`, zero credentials or query strings in logs, and zero cross-request search result caching.
   - Anchor Saved Filter (`qi-all-default-launches`) pre-use (`T1`) and post-use (`T3`) integrity verification (`SEARCH_ANCHOR_POSTCHECK=true`), plus restart-safe declarative `expectedAnchorProjects` support.
   - Server-side session cursor continuity (`SearchSessionStore`, viewer+role+criteria bound, single-use rotating token, `5 min` idle TTL).
3. **Stage 2.1 Operational Hardening & Final Targeted Remediation:**
   - **Dual launch-count & estimated-item query budgets (`H-01..H-03`):** Calibrated `SEARCH_MAX_LAUNCHES=50` + zero-extra-RPC `SEARCH_MAX_ESTIMATED_ITEMS=8000` (summing Step 1 `launch.statistics.executions.total`, always retaining `>= 1` launch) to bound PostgreSQL temp-sort disk spill on dense Shared System Test Launches (`1,440–2,000` cases/launch) without trimming normal `80`-case launches.
   - **Abort drain & zero-`504` rollout protection (`H-04`, `DEF-QA-S2-005`):** Single global upstream concurrency slot (`SEARCH_MAX_CONCURRENT=1`, `QUEUE_MAX=0`), calibrated `SEARCH_ABORT_DRAIN_HOLD_MS=3000` / `SEARCH_ABORT_DRAIN_HOLD_HEAVY_MS=8000`, `Recreate` rollout strategy when search is enabled, `lifecycle.preStop: sleep 5`, `terminationGracePeriodSeconds: 40`, shutdown `Connection: close`, and `server.closeIdleConnections()` — verified `0` `503`/`504`/socket errors during live `true → false` kill-switch transitions.
   - **Bounded query refill & deadline guard (`DEF-QA-S21-001`):** Strategy A+ and Path D refill loops now proactively stop before starting an unaffordable subsequent upstream page when remaining request deadline cannot cover expected page latency plus the mandatory `T3` post-check reserve (with graceful timeout degradation on unexpected page `2+` spikes while still engaging `DRAIN_HOLD`), returning `200 OK` with `totalAccuracy: "partial_coverage"`, `truncationReasons: [..., "deadline_exceeded"]`, and a valid `nextCursor` that resumes at the exact uncompleted page with zero skipped or duplicated physical records.
   - **Fail-closed Helm guardrails (`DEF-QA-S2-003/004`):** Ships strictly disabled by default (`search.enabled=false`, `search.allowedProjects=""`); Chart rendering fails fast on `replicaCount > 1` (single-pod mode), `maxConcurrent < 1`, unapproved `maxConcurrent > 1`, or `maxEstimatedItems < 500`, and resolves explicit `false` on either `search.enabled` or legacy `bff.search.enabled` fail-closed.

---

## 2. Frozen Supported Operating Envelope (`v0.6.0` Initial Release)

> [!IMPORTANT]
> The envelope below is the **verified operating boundary** for `v0.6.0`. It is **not** a guarantee of unlimited scalability. Operating outside these minimum resources or higher search bounds is unsupported unless re-validated on target hardware.

| Dimension | Frozen Verified Value | Notes / Enforcement |
|---|---|---|
| **ReportPortal API (`reportportal-api`)** | **`>= 2 CPU / 2 GiB RAM`** | Mandatory minimum (`1 CPU` API fails `RG-01` under saturation) |
| **PostgreSQL (`reportportal-postgresql`)** | **`>= 2 CPU / 1 GiB RAM`** *(2 GiB recommended)* | Mandatory minimum (`1 CPU` PG fails `RG-01`; `2 GiB` improves OS temp-sort cache) |
| **Portfolio BFF (`rp-portfolio`)** | **`250m CPU / 256 MiB RAM`** (req `50m / 96Mi`) | Observed peak `0.02–0.04` cores / `~34 MiB` RSS |
| **BFF Replicas & Rollout** | **`replicaCount: 1`** · **`strategy: Recreate`** (when enabled) | Enforced by Helm `fail` guard in `single-pod` coordination mode |
| **Global Expensive-Search Concurrency** | **`SEARCH_MAX_CONCURRENT = 1`** (`QUEUE_MAX = 0`) | Strict fail-fast (`429 search_busy`, `Retry-After: 2`) |
| **Maximum Searched Launches (Strategy A+)** | **`SEARCH_MAX_LAUNCHES = 50`** | Newest-first within `2,000`-launch Anchor Filter horizon |
| **Maximum Estimated Items (Strategy A+)** | **`SEARCH_MAX_ESTIMATED_ITEMS = 8,000`** | Zero-extra-RPC sum of Step 1 `statistics.executions.total` (single-launch exception applies; see §4) |
| **Path D Bounded Fallback Cap** | **`SEARCH_PATH_D_MAX_LAUNCHES = 18`** | Serial `c=1` per-launch k-way merge when Anchor Filter is absent/restricted/opted-out |
| **Request Deadlines & Scan Budget** | `upstreamTimeoutMs = 10,000` · `totalDeadlineMs = 12,000` | `maxScanPages = 5`, `maxScanRows = 500`, proactive refill deadline guard (`DEF-QA-S21-001`) |
| **Abort Drain Hold & Shutdown Grace** | `abortDrainHoldMs = 3,000` · **`abortDrainHoldHeavyMs = 8,000`** · **`preStop: sleep 5`** · **`terminationGracePeriodSeconds: 40`** | Protects PG against overlapping orphaned SQL (`peakPg <= 1`) and eliminates `RollingUpdate` `504`s |
| **Default Feature Posture** | **`search.enabled = false`** · **`search.allowedProjects = ""`** | Strictly fail-closed across all projects; explicit case-sensitive project allowlist required |

---

## 3. Supported Use Scenarios

When enabled on an allowlisted project within the frozen operating envelope (§2), `v0.6.0` supports:

1. **Scenario execution discovery across launches:** Locate recent runs of a scenario by partial `scenarioName` (including CJK), exact `testCaseId`, or Case-level attributes (`iattr`) across up to `50` recent matching launches.
2. **Failure discovery and investigation:** Filter executions by `FAILED` / `INTERRUPTED` / `SKIPPED` / `PASSED` / `STOPPED` / `CANCELLED`, defect category/subtype (`issueType`: `ti*`, `pb*`, `ab*`, `si*`, `nd*`), and retry presence (`hasRetries`) to triage regressions across runs.
3. **Supported Launch-level and Case-level query combinations:** Combine Launch-level narrowing (`window` up to `90d`, `launchName`, `lattr` exact `key:value` pairs, `includeInterrupted`) with Case-level criteria (`scenarioName`, exact `testCaseId`, distinct-key `iattr` pairs, `status`, `issueType`, `hasRetries`), with UI and API clearly separating Launch vs Case scopes.
4. **Exact physical execution inspection:** Inspect any returned execution by exact physical identity `(project, launchId, itemId)` via `mode=search_preview` — showing normalized status, defect classification, retry attempts, parameters, Launch context, bounded recent logs (`<= 20` newest entries), and one-click deep links to the exact native ReportPortal item and launch.
5. **Continuous investigation of multiple execution records:** Inspect multiple rows sequentially in the Split View / overlay detail pane while retaining the active bounded search session, loaded pages, cursor state, and selected execution context.
6. **Independent and Shared System Test Launch data shapes:** Supports both independent Instrument-type launches (`~50–100` cases/launch; all `50` launches fit within `8,000` estimated items) and Shared System Test Launches (`1,440–2,000` cases/launch).
7. **Dense-launch bounded search:** Automatically trims oldest tail launches on dense projects (`e.g. 10 × 1,600 → 5 × 1,600 = 8,000` cases) via `SEARCH_MAX_ESTIMATED_ITEMS=8000` while clearly surfacing `estimated_item_budget_exceeded` in both API and UI.
8. **Low-concurrency interactive use during active CI ingestion *(accepted initial use scenario)*:** Designed for individual QA engineers and small triage teams (`1` active search at a time) querying live projects while CI continues reporting (verified `0.0%` `429` for single active viewer `W3a`, `2.63%–4.41%` primary continuous stream `429`, `0.45%` fixed-rate CI drop, `6.38%` saturated CI drop on `>= 2/2` CPU).
9. **Projects with and without the configured Anchor Filter:** Projects with valid `qi-all-default-launches` use Strategy A+ (`<= 50` launches / `<= 8,000` estimated items); projects without a configured Anchor Filter (or `OPERATOR` roles lacking filter-ID permission, or explicit user opt-in on `409`) operate transparently in Path D bounded fallback (`<= 18` launches).

---

## 4. Known Limitations & Boundaries

> [!WARNING]
> **Multi-user concurrency disclosure:** Under `3` simultaneous active viewers polling at `10–15 s` intervals (`W3b`), the observed `429 search_busy` rejection rate was **`11.11%` (`3 / 27`)**, matching M/G/1/1 Erlang-B (`10.8%`) for `c = 1, queueMax = 0`. **This `11.11%` multi-viewer rejection rate does NOT satisfy the original `< 5.0%` multi-user `RG-02` threshold.** Low-concurrency interactive operation is the accepted initial use scenario for `v0.6.0`; general multi-user performance acceptance remains deferred.

1. **Maximum Launch coverage:** Strategy A+ searches at most **`50`** newest matching launches per query (capped from `200` to keep PostgreSQL temp-sort I/O safe during CI ingestion). `100`-launch and `200`-launch expansion are deferred.
2. **Estimated item budget & single-launch exception:**
   - Strategy A+ sums Step 1 `launch.statistics.executions.total` newest-first and stops admitting older launches once adding the next launch would exceed `SEARCH_MAX_ESTIMATED_ITEMS` (`8,000`).
   - **Single-launch exception:** The BFF **always admits at least `1` launch** (`kept.length === 0` is never rejected), even if the newest individual launch alone exceeds `8,000` statistical cases (e.g., a `10,000`-case launch).
     - When older candidate launches follow that ultra-dense launch, all older launches are trimmed (`coveredLaunchCount = 1`, `itemBudgetTrimmedCount >= 1`, `estimatedCoveredItems = 10,000 > maxEstimatedItems = 8,000`, `truncationReasons` includes `"estimated_item_budget_exceeded"`, `complete = false`).
     - When that ultra-dense launch is the **only** candidate launch in the window, it is searched untrimmed (`coveredLaunchCount = 1`, `itemBudgetTrimmedCount = 0`, `estimatedCoveredItems = 10,000`, `complete = true` unless another bound fires).
     - In both cases, execution remains bounded by `upstreamTimeoutMs = 10 s`, `totalDeadlineMs = 12 s`, `maxConcurrent = 1`, `DRAIN_HOLD = 8 s`, and the proactive refill deadline guard. Path D (`<= 18` launches) applies per-launch serial bounds (`pathDMaxUpstreamCalls` / `pathDMaxScanRows`) rather than `maxEstimatedItems`.
3. **Search time-window & Anchor Filter boundaries:**
   - Default window is `14d`; maximum explicit window is `90d`.
   - Strategy A+ only sees launches within the Anchor Filter's **`2,000`-launch** newest-first project horizon (`anchor_horizon_exceeded` + `horizon_boundary_tie_ambiguous` disclosed when exceeded).
   - **Stateless restart caveat (Decision `3d`):** Always declare provisioned projects in `search.expectedAnchorProjects`; otherwise, if the BFF pod restarts *and* the Anchor Filter is deleted before the first post-restart request, the read-only BFF cannot distinguish deletion from `never_configured` and routes to Path D.
   - **Residual ABA TOCTOU:** Because RP `5.15.6` `UserFilter` lacks an `ETag`/version field, an edit occurring after `T1` and reverted identically before `T3` cannot be proved by a read-only HTTP client on Page 1.
4. **Path D fallback limits:** Covers at most **`18`** launches via serial `c = 1` per-launch requests (`pathDMaxUpstreamCalls` / `pathDMaxScanRows`). Per-launch failures surface honestly as `partial_coverage` with `failedLaunchIds` / `partial_launch_failure_order_gap`; deadline-deferred launches remain in `unscannedLaunchIds` for `nextCursor` continuation.
5. **Global concurrency of one:** Strictly `SEARCH_MAX_CONCURRENT = 1`, `QUEUE_MAX = 0` inside a single BFF replica (`strategy: Recreate` when search is enabled causes a `~10–15 s` `/portfolio` pause during `false→true` or `true→true` upgrades; `true→false` kill-switch uses `RollingUpdate` with `0` `503`/`504`s).
6. **Search-busy (`429`) & `Retry-After` behaviour:** Concurrent requests arriving while the single slot is occupied or in `DRAIN_HOLD` fail fast with HTTP `429 search_busy` (`Cache-Control: private, no-store`, `Retry-After: 2` during normal occupancy; `3` or `8` during abort `DRAIN_HOLD`).
7. **Observed multi-viewer rejection rate:** `11.11%` (`3/27`) under `3` simultaneous active viewers (`W3b`, above `< 5%`); low-concurrency interactive use is the accepted v0.6.0 scope.
8. **Supported and unsupported query combinations:**
   - Repeated same-key `iattr` clauses are rejected (`400 item_same_key_unsupported`, Decision `3a`).
   - No cross-request search result caching (Decision `3b`).
   - `DEBUG` and `IN_PROGRESS` launches are strictly excluded; `INTERRUPTED` launches are excluded unless `includeInterrupted=true`.
   - `iattr` post-filtering strips inherited Launch attributes that RP `5.15.6` matches via `filter.has.compositeAttribute`; `testCaseId` post-filtering removes Java 32-bit `testCaseHash` collisions; filtering `issueType=ti*` alongside `SKIPPED` items includes RP's auto-`TI` quirk (`skipped_auto_ti_included` warning).
9. **Query deadline & partial-coverage semantics:** Total deadline is `12,000 ms` (`10,000 ms` per upstream call). When multi-page post-filter refilling reaches the scan budget (`5` pages / `500` rows) or remaining deadline cannot cover another page plus `T3` post-check (`DEF-QA-S21-001`), BFF returns `200 OK` with `totalAccuracy: "partial_coverage"`, `truncationReasons` (`scan_budget_exceeded` / `deadline_exceeded`), `empty_slice_more_available` (if 0 survivors in that slice), and a valid `nextCursor`. HTTP `504 upstream_timeout` is returned if Page 1 itself times out before any page completes.
10. **Upstream SQL cancellation limitations:** ReportPortal `5.15.6` emits `0` PostgreSQL `PQcancel` calls when an HTTP client disconnects, and default PostgreSQL `18.6` runs with `statement_timeout = 0`. BFF `DRAIN_HOLD` (`8,000 ms` heavy vs `<= 2,249 ms` measured dense residual) prevents overlapping orphaned queries (`peakPg = 1`), while optional DBA role-scoped `statement_timeout` remains outside BFF scope.
11. **Bounded log-preview capability (Decision `3f`):** `mode=search_preview` retrieves at most `20` newest logs (`logTime,DESC`), capped at `8 KiB`/entry and `64 KiB` total, with attachment metadata only; full logs and attachments open in native ReportPortal UI.
12. **Duplicate execution identity verification scope (Decision `3g`):** `pageDuplicateInLaunch` flags duplicate `testCaseId`s within the currently returned result page only; full-launch cardinality is not scanned during `mode=search_preview` (`launchCardinality: null`, `isAmbiguousInLaunch: null`).
13. **Unsupported or unverified resource / platform configurations:**
    - Legacy **`1 CPU` API / `1 CPU` PG** is **UNSUPPORTED** for saturated continuous search (`14.47%` drop @ `50L`).
    - **`maxLaunches = 200`** is **UNSUPPORTED** on single-primary PostgreSQL (`10.24%–12.20%` drop even at `2/3` CPU with `0%` throttling due to `~504 MB/arm` temp-sort disk I/O).
    - Multi-replica BFF without distributed coordination is blocked by Helm.
    - Verified strictly on ReportPortal `26.0.7` (`5.15.6`); ReportPortal `6.x` / `26.1+` is unverified.
    - Local verified container image is `linux/arm64` only; x86_64 clusters must rebuild with `--platform linux/amd64`.
14. **Unexecuted workloads & test caveats:** `Tier XL` (`129,600` cases) and `Stress` (`300,000` cases) datasets, VoiceOver/Retina manual accessibility passes, and real fault-injection (vs Playwright `page.route()` for `TC-UX-008/011/019`) were not executed. Pre-existing `BUG-EXT-01` (`rpClient.ts` `listDebugLaunches`) is completely bypassed by search.

---

## 5. Architecture & Engineering Rationale

1. **Strategy A+ & Path D:** Strategy A+ leverages ReportPortal's single-call `GET /v1/{project}/item?filterId=<anchor>&filter.in.launchId=...` to sort and filter executions across up to `50` pinned launches in one SQL query, with server-side cursor sessions for refill pagination. When an Anchor Filter is absent, restricted (`OPERATOR`), or explicitly opted out on `409`, Path D degrades cleanly to serial `c = 1` per-launch k-way merge (`<= 18` launches) preserving global `startTime DESC, itemId DESC` ordering.
2. **Role of the Anchor Saved Filter (`qi-all-default-launches`):** ReportPortal `5.15.6` requires a Launch `filterId` to query `/v1/{project}/item` across multiple launches. Requiring a single immutable spec (`type: Launch`, `number >= 1`, `startTime DESC`) with `T1` pre-check + `T3` post-check + `expectedAnchorProjects` ensures no silent scope narrowing or horizon inversion if a member edits or deletes the filter.
3. **Why Community REST APIs (Option B):** Using only read-only Community `GET` APIs with delegated viewer Bearer tokens requires zero ReportPortal Java/PF4J modifications, zero direct PostgreSQL credentials, strict native RBAC inheritance, and instant non-invasive rollback.
4. **Upstream SQL join fan-out & temporary disk I/O:** Live `EXPLAIN (ANALYZE, BUFFERS)` and `pg_stat_database` profiling proved all tables already use B-tree indexes (zero missing indexes). The true bottleneck is ReportPortal `5.15.6` jOOQ generating a **3-way `LEFT OUTER JOIN` Cartesian product** (`item_attribute × launchAttribute × statistics ≈ 92×` intermediate rows per leaf) executed **twice** (`SELECT` + `COUNT(*)`) per `iattr` request, spilling `67.6–305.3 MB` of external-merge sort temp files under PostgreSQL's `work_mem = 4 MB`.
5. **Dual Launch-count (`50`) & estimated-item (`8,000`) budgets:** `iattr` latency and temp spill scale strictly linearly with **total leaf cases (`~0.41 ms/case`, `~19 KB temp/case`)**, not launch count alone (`5 × 1,600` matches `100 × 80`). Pairing `maxLaunches = 50` with zero-extra-RPC `maxEstimatedItems = 8,000` protects dense Shared System Test Launches while leaving standard `80`-case runs completely untrimmed.
6. **Operational protection & deployment constraints:** Single-pod `c = 1` gating, `8,000 ms` abort `DRAIN_HOLD`, `Recreate` rollout when enabled, `preStop: sleep 5` + `40 s` grace, fail-closed `search.enabled=false` / `allowedProjects=""`, authz-first enforcement, and zero query-string logging isolate CI ingestion from search load and prevent credential/query leakage. Production Ingress controllers logging access requests must strip query strings (`$uri`, not `$request_uri`).
7. **Why a separate search index is out of scope:** Standing up an independent OpenSearch/index pipeline would introduce stateful infrastructure, continuous synchronization lag, duplicate RBAC enforcement, and operational overhead disproportionate to a lightweight Community discovery utility.

---

## 6. Deployment, Pilot Enablement, Monitoring & Troubleshooting

### 6.1 Exact Source & Release Artifact References

- **GitHub Repository / Branch:** `https://github.com/NickYin0125/rp-portfolio-dashboard.git` · `v1.1-product-craft`
- **Immutable Release Tag:** **`v0.6.0`** *(exact Git commit SHA is recorded on annotated tag `v0.6.0`; promoted with metadata-only delta from approved candidate `0.6.0-rc4` @ `808b1e85d7fb2155b16bb751587dc47d54a1209b` — [RC4_TRACEABILITY_MANIFEST.json](output/find-test-executions-v3/stage2/RC4_TRACEABILITY_MANIFEST.json))*
- **Verified Container Image (`linux/arm64`, local Docker + `kind-rp2607` only — not pushed to any remote registry):**
  - Tag: **`rp-portfolio:0.6.0`**
  - Docker Image Config ID: `sha256:d1b33d114bc153297a7c340d6759ce6f95f68facef3a130423bead8d41c394c0` (`165,661,822 B`, built `2026-12-13T14:07:46Z`)
  - containerd OCI Import Digest (`kind-rp2607`): `sha256:970f6cb1726dd13ae75063b57fbabf97bb6fe9b292589998e37dbcf9b2504ce7`
  - UI bundle parity with verified `0.6.0-rc3`/`rc4`: **exact byte-for-byte match** (`ExecutionSearchModal-BCowNXBS.js` `118.36 kB` / `30.14 kB` gzip, `ExecutionSearchModal-BmdjeSPG.css` `50.69 kB` / `9.13 kB` gzip, `index-BItRjEig.js` `767.19 kB`)
- **Default-Off Helm Template SHA-256 (`Chart 0.3.0`):** `dba4ff7336890164b4b9329c985d07f7926d7fed4580c65487e3f7c26f3a6816` (`values.executive.yaml`: `bc84fb3c4cbb2f2a1002ab96c04eb053d75b81ddaf7f030baa5ddd98f696fa75`)
- **Preserved Rollback Tags:** `v0.5.7` (`bfdc56b`, active prior baseline, `rp-portfolio:0.5.7` `sha256:286fdccb92e1...`), `v0.5.6`, `v1.1.0` (`0.5.1`), `v1.0.0` (`0.4.3`)
- **Dockerfile / Helm Chart / Manifest:** [deploy/Dockerfile](deploy/Dockerfile) · [deploy/helm/rp-portfolio/Chart.yaml](deploy/helm/rp-portfolio/Chart.yaml) (`0.3.0`) · [deploy/rp-plugin/portfolio-remote-manifest.json](deploy/rp-plugin/portfolio-remote-manifest.json) (`0.6.0`)

### 6.2 Build & Offline Packaging

```bash
# Build from annotated tag v0.6.0 (or target platform linux/amd64 for x86_64 clusters)
git checkout v0.6.0
docker build -f deploy/Dockerfile -t rp-portfolio:0.6.0 .

# Optional: x86_64 target or air-gapped Node mirror
docker buildx build --platform linux/amd64 \
  --build-arg NODE_IMAGE=<private-registry>/node:22-alpine \
  -f deploy/Dockerfile -t <private-registry>/rp-portfolio:0.6.0 --load .

docker inspect rp-portfolio:0.6.0 --format 'Id={{.Id}} Arch={{.Architecture}} OS={{.Os}} Size={{.Size}}'
```

*(Zero external network dependencies at runtime: Node 22 Alpine, compiled BFF, React UI, and self-hosted Geist fonts are bundled inside the image.)*

### 6.3 Required Minimum Resources & Default-Off Installation

1. **Verify upstream sizing BEFORE enabling search:**
   - `reportportal-api` limits **`>= 2 CPU / 2 GiB RAM`**
   - `reportportal-postgresql` limits **`>= 2 CPU / 1 GiB RAM`** *(2 GiB recommended)*
   - `rp-portfolio` limits `250m CPU / 256 MiB RAM`, `replicaCount: 1`
2. **Install / upgrade default-off (all projects disabled by default):**
   ```bash
   cp deploy/helm/rp-portfolio/values.pilot.example.yaml /path/to/values.prod.yaml
   # Replace image.repository, ingress.className, ingress.host (same-origin as RP),
   # upstream.url, upstream.apiBasePath, upstream.publicUiUrl, portfolio.department, portfolio.streams[]
   # NEVER put RP tokens, API keys, or passwords in values files!

   helm lint deploy/helm/rp-portfolio -f /path/to/values.prod.yaml
   helm upgrade --install rp-portfolio deploy/helm/rp-portfolio \
     --namespace rp-portfolio --create-namespace \
     -f /path/to/values.prod.yaml --wait --timeout 3m
   ```
3. **Register or refresh REMOTE Plugin Manifest (optional badge sync):**
   - Sidebar URLs (`/portfolio/?embed=rp` and `/portfolio/?embed=rp&app=project`) are unchanged since `0.5.7`; upgrading Helm serves the new UI/BFF immediately. To sync the plugin badge in **Administrate → Plugins**, download `GET https://<rp-host>/portfolio/rp-plugin-manifest.json` and re-upload as `ADMINISTRATOR`.

### 6.4 Controlled Pilot Enablement *(Execute ONLY After Explicit Pilot Authorization)*

1. **Prepare Anchor Filter on the approved pilot project** (`qi-all-default-launches`: `type: Launch`, single condition `number >= 1`, `startTime DESC`; step-by-step UI & REST commands in [ANCHOR_FILTER_RUNBOOK.md §1](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md)).
2. **Enable on a single explicitly allowlisted project** (keeps frozen caps `50L / 8,000 items / c=1 / 8s drain hold`):
   ```bash
   helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
     --reuse-values \
     --set search.enabled=true \
     --set-string search.allowedProjects="<pilot-project-slug>" \
     --set-string search.expectedAnchorProjects="<pilot-project-slug>" \
     --wait --timeout 3m
   ```
   *(Expect a `~10–15 s` `/portfolio` pause during `false → true` `Recreate` transition.)*

### 6.5 Interpreting Search Coverage, Monitoring CI Impact & Troubleshooting

- **Coverage interpretation:**
  - `Complete`: All candidate launches within the time window and `2,000`-launch horizon were scanned with exact counts.
  - `Exact within bounds`: Search was bounded by `launch_cap_exceeded` (`> 50` launches), `estimated_item_budget_exceeded` (`> 8,000` estimated cases — older tail launches trimmed; newest single launch always kept), `anchor_horizon_exceeded` (`> 2,000` project launches), or `upstream_url_budget_exceeded`, with exact count inside the covered subset.
  - `Upper bound`: `iattr` or `testCaseId` post-filtering is active and unconsumed upstream pages remain; total shown is an upper bound.
  - `Partial coverage`: Request stopped cleanly at scan budget (`5` pages / `500` rows), proactive deadline guard (`deadline_exceeded`), or Path D per-launch failure (`partial_launch_failure`); follow `nextCursor` ("Next page / Continue scanning") or narrow criteria.
- **Monitoring search impact on CI ingestion:**
  - Inspect `rp-portfolio` JSON stdout logs (`kubectl -n rp-portfolio logs deploy/rp-portfolio`) for `event: "search_slot_drain_hold"`, `truncationReasons`, `estimatedCoveredItems`, `upstreamCalls`, and response latency (zero query strings or tokens logged).
  - Monitor `reportportal-api` and `reportportal-postgresql` container CPU throttling (`nr_throttled / nr_periods`), PostgreSQL `pg_stat_database.temp_bytes` / `temp_files`, active search queries in `pg_stat_activity` (must stay `<= 1`), and CI test-item write rate / P95 latency.
- **Common operational responses:**
  - **`429 search_busy`:** Single global slot is occupied (`Retry-After: 2`) or draining after an abort (`Retry-After: 3` or `8`). Retry after countdown; if persistent under active teams, confirm single replica (`kubectl -n rp-portfolio get pods`) and check for repeated slow `iattr` queries.
  - **`409 anchor_filter_modified` / `deleted` / `recreated`:** Inspect `qi-all-default-launches` via read-only `GET /api/v1/{project}/filter?filter.eq.name=qi-all-default-launches` and restore `number >= 1` + `startTime DESC` (see [ANCHOR_FILTER_RUNBOOK.md §3](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md)). Viewers may opt into Path D (`<= 18` launches) in the interim.
  - **`504 upstream_timeout` vs `200 partial_coverage` (`deadline_exceeded`):** Multi-page refill timeouts degrade to `200 partial_coverage` + `nextCursor`; `504` occurs only if Page 1 itself exceeds `10 s` / `12 s` (narrow time window, add `lattr`, or verify API/PG CPU is not throttled).

### 6.6 Emergency Disablement (`< 30 s`, Zero Code Rebuild) & Rollback

```bash
# 1. Master kill switch (RollingUpdate, zero 503/504 verified in ~8.7s)
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
  --reuse-values --set search.enabled=false --wait --timeout 60s

# 2. Or revoke allowlist while keeping deployment intact (strict fail-closed = 0 projects)
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
  --reuse-values --set-string search.allowedProjects="" --wait --timeout 60s

# 3. Full rollback to frozen v0.5.7 baseline (zero DB/RP rollback required)
helm history rp-portfolio -n rp-portfolio
# Option A (when prior v0.5.7 revision is present in Helm history; use --history-max 20 on upgrades):
helm rollback rp-portfolio <v0.5.7-revision> -n rp-portfolio --wait --timeout 120s

# Option B (when Helm's default --history-max=10 pruned older revisions, as in kind-rp2607 where Rev 18 was pruned during Stage 2.1):
mkdir -p /tmp/rp-v057 && git archive v0.5.7 deploy/helm/rp-portfolio | tar -x -C /tmp/rp-v057
helm upgrade rp-portfolio /tmp/rp-v057/deploy/helm/rp-portfolio -n rp-portfolio \
  -f /tmp/rp-v057/deploy/helm/rp-portfolio/values.executive.yaml --wait --timeout 120s
```

---

## 7. Deferred Future Enhancements (Not in `v0.6.0`)

The following capabilities are intentionally deferred until driven by observed production usage, search coverage needs, operational metrics, and real user feedback:

- Expanding `SEARCH_MAX_LAUNCHES` to `100` or `200` launches.
- Expanding `SEARCH_MAX_ESTIMATED_ITEMS` beyond `8,000` cases.
- Increasing global search concurrency beyond `1` (`SEARCH_MAX_CONCURRENT > 1`) or qualifying general multi-user `RG-02` (`< 5%` `429` under `>= 3` simultaneous active viewers).
- Distributed cross-pod concurrency coordination or request queueing infrastructure.
- Independent search indexing architecture (e.g., OpenSearch).
- Large-scale `Tier XL` / `Stress` performance exploration or contract amendments to upstream `statistics$executions$total=1` filtering.

---

## 8. Smoke Checks & Verification Record (`0.6.0`)

```bash
RP_HOST="https://<rp-host>"
curl -sS -o /dev/null -w "/portfolio -> %{http_code}\n" "${RP_HOST}/portfolio"                       # 302 -> /portfolio/
curl -sS -w " -> %{http_code}\n" "${RP_HOST}/portfolio/healthz"                                      # 200 {"status":"ok"}
curl -sS -I "${RP_HOST}/portfolio/" | grep -iE "HTTP/|x-frame-options|content-security-policy"       # 200, SAMEORIGIN, frame-ancestors 'self'
curl -sS -o /dev/null -w "/api/overview (unauth) -> %{http_code}\n" "${RP_HOST}/portfolio/api/overview"             # 401
curl -sS -o /dev/null -w "/executions/search (unauth) -> %{http_code}\n" "${RP_HOST}/portfolio/api/projects/<p>/executions/search" # 401
curl -fsS "${RP_HOST}/portfolio/rp-plugin-manifest.json" | grep '"version"'                          # "0.6.0"
# Authenticated with default-off flags: GET .../executions/search -> 404 {"error":"search_feature_disabled"}
```

### Final Release Verification Summary (`0.6.0` Promoted from Verified `0.6.0-rc4`)

Executed against the synchronized `0.6.0` release tree (zero functional delta from approved `0.6.0-rc4` @ `808b1e85`) and live `kind-rp2607` staging (**Helm Rev `64`**, pod **`rp-portfolio-68476958d5-59xmc`**, **default-off**; full evidence in [RELEASE_MANIFEST.json](RELEASE_MANIFEST.json), [RC4_TRACEABILITY_MANIFEST.json](output/find-test-executions-v3/stage2/RC4_TRACEABILITY_MANIFEST.json), [STAGE21_QA_ADDENDUM.md](output/find-test-executions-v3/stage2/qa-evidence/STAGE21_QA_ADDENDUM.md), and [STAGE2_UX_VERIFICATION_REPORT.md](output/find-test-executions-v3/ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md)):

| Verification Track | Scope | Result |
|---|---|---|
| **Local Unit, Typecheck, Build & Rules (`0.6.0`)** | `bff` **`82/82`** (`636.6 kb`), `prototype` **`179/179`** (lazy modal `30.14 kB` gzip JS / `9.13 kB` gzip CSS, byte-identical to `rc3`/`rc4`), Python `latest_rules.py` **`15/15`** | **PASS** |
| **Helm & Manifest Parity (`0.6.0` / `Chart 0.3.0`)** | `Chart 0.3.0` / `appVersion: "0.6.0"`; `helm lint` **`3/3`**, negative & fail-closed guards **`4/4`**, live `/portfolio/rp-plugin-manifest.json` exact JSON match (`"version": "0.6.0"`) | **PASS** |
| **Stage 2.1 Operating Envelope (`rc3`, `2/2` CPU)** | `W1` saturated drop `6.38%`, `W2` fixed `45 l/s` drop `0.45%`, `Dense 5L=8k` drop `8.80%`, `W3a` `0.0%` `429`, `RG-03` `206.7–418.9 ms`, `RG-04` `1,219–3,052 ms`, `RG-05` `0%` operational `5xx`, `RG-06` peak `1`, `RG-07` `91,333/91,333` (`100%`) *(3-viewer `W3b` `11.11%` > `5%` honestly disclosed & deferred)* | **PASS *(low-concurrency envelope)*** |
| **`DEF-QA-S21-001` & Dense/Exception Regression (`rc4`)** | Dense `5L = 8,000` `0`-survivor `iattr`: **`HTTP 200`** (`10,605 ms`), `partial_coverage`, `deadline_exceeded`, `postChecked=true`, valid `nextCursor`, **`0` `DRAIN_HOLD`**; dense `800/800` & `400/400` exact tuples; live single-launch `> budget` exception (`1/5`, `1,600` items, `4` trimmed); `qi-fte-poc` `50L` PASS | **`VERIFIED_FIXED`** |
| **Live Default-Off Release Smoke (`0.6.0`, Helm Rev `64`)** | Pod `rp-portfolio-68476958d5-59xmc` (`sha256:d1b33d11...`): `/portfolio` `302`, `/healthz` `200`, `/portfolio/` `200`+CSP/SAMEORIGIN, unauth `401`, served manifest exact match `"0.6.0"`, startup log confirms `searchEnabled: false` & `searchAllowedProjectsCount: 0`, **`0` log leaks** | **PASS (`84/84` QA, `19/19` UX, `0` open defects)** |
