# Quality Intelligence Suite V1.2 — Current Release (`0.6.3`)

> **Authoritative Release Guide for Deployment & Offline Packaging.**  
> **Release Status:** **Owner UAT completed; approved for `0.6.3` release** (`2026-12-19`, promoting the Owner-accepted QI Craft implementation from `qi_craft_implementation_062` @ `ebc2e49` onto `v1.1-product-craft`). Actual workplace effectiveness will be evaluated during subsequent real use.  
> **Release Tag:** **`v0.6.3`** · **Helm Chart:** **`rp-portfolio` `0.3.3`** (`appVersion: "0.6.3"`) · **REMOTE Plugin Manifest:** **`0.6.3`**  
> **Default Feature Posture:** Cross-Launch Execution Search (`Find Test Executions MVP`) ships **STRICTLY DISABLED BY DEFAULT** (`search.enabled=false`, `search.allowedProjects=""`) in repository/Chart defaults. **Active-project Pilot Activation requires separate explicit project allowlist authorization.**  
> **Immediate Rollback Baseline & Preserved Prior Releases:** **`v0.6.2`** (annotated tag `v0.6.2`, commit `757150829e6ea8255fef57e9d9ec31850dcdc6a7`, Helm Chart `0.3.2`, local `rp-2607` Helm rev `67`, image `rp-portfolio:0.6.2` `sha256:a038103b55c53380c6d62b08694e30f7dcfb3defce4e00306d48f9813e2a65b8`) · **`v0.6.0`** (`6889e91844e331526b5c0510e2053eb4d6cdccef`, Chart `0.3.0`) · **`v0.5.7`** (`bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`, Chart `0.2.1`).  
> Machine-readable counterpart: [RELEASE_MANIFEST.json](RELEASE_MANIFEST.json) · Owner UAT Approval Receipt: [OWNER_RELEASE_DECISION_063.md](docs/evidence/qi-craft-closeout-20261219/OWNER_RELEASE_DECISION_063.md) · Ops Runbook: [ANCHOR_FILTER_RUNBOOK.md](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md) · Chinese Ops Manual: [docs/PORTFOLIO_DASHBOARD_MANUAL.md](docs/PORTFOLIO_DASHBOARD_MANUAL.md).

---

## 1. Current Product Version & Release Notes (`0.6.3`)

| Field | Value |
|---|---|
| **Product Release** | Quality Intelligence Suite **V1.2** — Portfolio A/B & Project A/B Craft Release (`0.6.3`, Cross-Launch Search Default-Off in Chart) |
| **Owner Acceptance** | **Owner UAT completed; approved for 0.6.3 release** ([OWNER_RELEASE_DECISION_063.md](docs/evidence/qi-craft-closeout-20261219/OWNER_RELEASE_DECISION_063.md)) |
| **Application Version** | **`0.6.3`** |
| **Helm Chart** | `rp-portfolio` version **`0.3.3`** (`appVersion: "0.6.3"`) |
| **Local `rp-2607` Helm Revision** | **`68`** (`rp-portfolio` namespace; immediate rollback rev **`67`** = `0.6.2`) |
| **Container Image (`linux/arm64`)** | `rp-portfolio:0.6.3` (Docker Image ID `sha256:8361d29c6d2063204a7c4ab6113cf29a36f42fcf929166fa9aa8493107c120b6`, `kind-rp2607` OCI digest `sha256:9e5d03bf7c1c67699a5266f2f158e80f2b7788165c30ec606885b68c419ea45d`) |
| **REMOTE Plugin Manifest** | `portfolio-overview` (`Quality Intelligence`), version **`0.6.3`** (`/portfolio/?embed=rp` & `/portfolio/?embed=rp&app=project`, dynamic `/portfolio/rp-plugin-manifest.json`) |
| **Repository / Branch / Tag** | `https://github.com/SeaFoodKiller/rp-portfolio-dashboard.git` · `v1.1-product-craft` · annotated tag **`v0.6.3`** |
| **Build Source Commit** | `b123d70b0b9542e25e17e287189f5fd84ca7f91e` (integrating accepted candidate `ebc2e4904a974cd5c6934ff152625c229c973782`; `v0.6.3` tag sits on the immediately following doc-only release record commit with 0-line delta in build inputs) |
| **Immediate Rollback Baseline** | **`0.6.2`** (`v0.6.2`, `7571508`, Chart `0.3.2`, Helm rev `67`, `rp-portfolio:0.6.2`) · Preserved: `0.6.0` (`6889e91`), `0.5.7` (`bfdc56b`) |
| **Tested ReportPortal Target** | ReportPortal **`26.0.7`** (`service-api` & `service-ui` **`5.15.6`**, `service-authorization` **`5.15.2`**, `postgres:18.6`) |
| **Supported Locales** | `en` (`en-GB`), `zh-CN` (`zh-CN`), `zh-TW` (`zh-HK`, Hong Kong FinTech register) — **`1,659`** synced keys each |

### What Changed Since `0.6.2` (`0.6.3` — Owner-Accepted QI Craft Implementation)

1. **Portfolio A — Action-First Executive Brief & Decision Clarity:**
   - Separates **Quality Risk** (`Critical` / `Attention` failures and drops) from **Execution / Reporting Gaps** (`Interrupted`, `Stale/Overdue`, `NoResult`, `Unavailable`), keeping counted weighted pass rates strictly untainted.
   - Bounded case distribution bar (`<= 11` DOM nodes even at 2,000 cases/run), unified 5-bucket qualification symbols, and honest empty / all-healthy / reporting-follow-up-only / tied-priority states.
2. **Portfolio B — Compact Streams Comparison:**
   - Compact horizontal summary strip, shared-zero percentage-point (`pp`) delta axis (`0.0 px` alignment spread), distinct non-comparable texture patterns, and local table-only `Not counted` filtering without mutating global denominators.
3. **Project A — Single-Case Evidence-First Investigation Workspace:**
   - Full-width single-case workspace (`CaseInvestigationWorkspace.tsx`) with logs/evidence first, cross-page `J`/`K` navigation, `Esc` focus/scroll restoration, DST-safe event-instant local timestamps with canonical UTC tooltip, monotonic stale-response suppression, and full **Compare roundtrip list continuity (`ER-01`)** preserving `pageSize` (`25`/`50`/`100`), page index, filter, sort, origin row focus, and `scrollY`.
4. **Project B — Opt-In Dual-Case Side-by-Side Verification:**
   - User-initiated dual-case verification (`DualCaseCompareView.tsx`) with independent pinned/compare identities, neutral lexical difference banner (no overclaiming of root cause), out-of-filter pinned disclosure, per-pane error/retry isolation, narrow-viewport stacking, and hard cross-context/403 state purge.
5. **Host Plugin Hygiene, Preferences & Suite Hardening (`ER-02`, `ER-03`, `REV-ADV-01`):**
   - `syncRpParentProjectHash` (`prototype/src/data/rpEntry.ts`) preserves the active `/plugin/<slug>` route; formal release uses `/portfolio/` and `portfolio-overview` (`portfolio`, `project-quality`) exclusively with zero routing to temporary UAT deployments.
   - Verified real persistence and reset for table density (`Compact` / `Comfortable`) and Overview display preferences (`History`, `Show numbers`) with graceful degradation when browser storage is blocked.
   - Removed hardcoded demo-password fallback from E2E scripts (`REV-ADV-01`) and enforced strict env-only credentials plus live `401`/`403` boundary assertions.
6. **Preserved Exclusions & Unchanged Baselines:**
   - **Overview R6 remains excluded** (`OverviewWorkspace.tsx` and `diagnosticTrack.ts` have 0 diff lines vs `v0.6.2`); `0.6.2` diagnostic track fixes and Portfolio return navigation (`navId`) remain intact.
   - **TEST-11 pagination controls** (first/last/direct page jump) remain excluded (`ER-01` preserves existing pagination controls and position).

### What Changed Since `0.6.0` (`0.6.1` + `0.6.2` Retained)

- **Round 2 Defect Fixes:** Dedicated non-matrix `interrupted_outcome` classification in Compare (`100%` conservation), local/UTC log timestamp display/copy parity, and non-overlapping Overview diagnostic rail + wrapping tray with grouped missing dates.
- **Navigation-Bound Portfolio Return Continuity (`0.6.2`):** `navId` anchored in `history.state` + bounded `sessionStorage` restoring view, scope, filters, grouping, sort, `scrollY`, and source focus across in-app Portfolio link and Browser Back.

### What Changed Since `0.5.7` (`0.6.0` V1.2 Baseline Retained)

- Opt-in, bounded, lazy-loaded **Cross-Launch Test Execution Search (`Find Test Executions MVP`)** (`prototype/src/project/` + `bff/src/search/`), shipping strictly **disabled by default** (`search.enabled=false`, `search.allowedProjects=""`) in Chart defaults, operating on Community REST APIs (`Option B`) within the frozen operating envelope (§2).

---

## 2. Frozen Supported Operating Envelope (Cross-Launch Search, Since `v0.6.0`)

> [!IMPORTANT]
> The envelope below is the **verified operating boundary** for optional Cross-Launch Execution Search (`search.enabled=true`). It is **not** a guarantee of unlimited scalability. Operating outside these minimum resources or higher search bounds is unsupported unless re-validated on target hardware.

| Dimension | Frozen Verified Value | Notes / Enforcement |
|---|---|---|
| **ReportPortal API (`reportportal-api`)** | **`>= 2 CPU / 2 GiB RAM`** | Mandatory minimum (`1 CPU` API fails `RG-01` under saturation) |
| **PostgreSQL (`reportportal-postgresql`)** | **`>= 2 CPU / 1 GiB RAM`** *(2 GiB recommended)* | Mandatory minimum (`1 CPU` PG fails `RG-01`; `2 GiB` improves OS temp-sort cache) |
| **Portfolio BFF (`rp-portfolio`)** | **`250m CPU / 256 MiB RAM`** (req `50m / 96Mi`) | Observed peak `0.02–0.04` cores / `~34 MiB` RSS |
| **BFF Replicas & Rollout** | **`replicaCount: 1`** · **`strategy: Recreate`** (when search enabled) | Enforced by Helm `fail` guard in `single-pod` coordination mode |
| **Global Expensive-Search Concurrency** | **`SEARCH_MAX_CONCURRENT = 1`** (`QUEUE_MAX = 0`) | Strict fail-fast (`429 search_busy`, `Retry-After: 2`) |
| **Maximum Searched Launches (Strategy A+)** | **`SEARCH_MAX_LAUNCHES = 50`** | Newest-first within `2,000`-launch Anchor Filter horizon |
| **Maximum Estimated Items (Strategy A+)** | **`SEARCH_MAX_ESTIMATED_ITEMS = 8,000`** | Zero-extra-RPC sum of Step 1 `statistics.executions.total` (single-launch exception applies) |
| **Path D Bounded Fallback Cap** | **`SEARCH_PATH_D_MAX_LAUNCHES = 18`** | Serial `c=1` per-launch k-way merge when Anchor Filter is absent/restricted/opted-out |
| **Request Deadlines & Scan Budget** | `upstreamTimeoutMs = 10,000` · `totalDeadlineMs = 12,000` | `maxScanPages = 5`, `maxScanRows = 500`, proactive refill deadline guard (`DEF-QA-S21-001`) |
| **Abort Drain Hold & Shutdown Grace** | `abortDrainHoldMs = 3,000` · **`abortDrainHoldHeavyMs = 8,000`** · **`preStop: sleep 5`** · **`terminationGracePeriodSeconds: 40`** | Protects PG against overlapping orphaned SQL (`peakPg <= 1`) and eliminates `RollingUpdate` `504`s |
| **Repository Default Feature Posture** | **`search.enabled = false`** · **`search.allowedProjects = ""`** | Strictly fail-closed across all projects; explicit case-sensitive project allowlist required |

---

## 3. Supported Use Scenarios

1. **Formal Portfolio Overview & Project Quality Intelligence (`/portfolio/`, `/portfolio/?app=project`, RP sidebar `portfolio` & `project-quality`):**
   - Executive triage across configured business streams (`streams.yaml`) strictly intersected with each viewer's native ReportPortal `assignedProjects`.
   - Action-first Portfolio A brief, compact shared-zero Portfolio B table, full-width single-case Project A evidence investigation, opt-in Project B dual-case comparison, Full Compare with `ER-01` list continuity, Stability, and Explorer workspaces.
2. **Optional Cross-Launch Test Execution Search (when explicitly enabled per allowlisted project within §2):**
   - Partial `scenarioName` (including CJK), exact `testCaseId`, separated Launch (`lattr`, up to `90d`) and Case (`iattr`, status, `issueType`, `hasRetries`) discovery across up to `50` launches / `8,000` estimated items (Strategy A+) or `18` launches (Path D), designed for low-concurrency interactive triage during active CI ingestion.

---

## 4. Known Limitations & Boundaries

### 4.1 `0.6.3` QI Craft & Scenario Tooling Boundaries *(Owner-Accepted Operational Limitations / Not Fixed)*

1. **Temporary two-environment UAT refresh helper (`seeder/qi_craft_scenario.py refresh --apply-k8s`) — *Owner-accepted operational limitation / not fixed*:** ConfigMap updates across temporary isolated candidate/baseline environments are sequential and non-atomic; no further two-environment coordination or rollback engineering is planned for this release. It never touches formal `/portfolio/`.
2. **Interrupted synthetic scenario seeding (`seeder/qi_craft_scenario.py seed`) — *Owner-accepted operational limitation / not fixed*:** Automatic interrupted-run recovery is not implemented. If scenario seeding stops midway, follow the Owner's manual workflow: delete the specific incomplete residual synthetic Launch in ReportPortal UI/API and rerun the command.
3. **Historical UAT artifacts (`g2` dataset IDs, expiry timestamp, and `/portfolio-craft/` links):** Records preserved under [docs/evidence/qi-craft-closeout-20261219/](docs/evidence/qi-craft-closeout-20261219/) describe historical `2026-12-19` UAT evidence (`qi-craft-uat-20261219-g2`, `#23805..#23825`) and are not live production configuration or dynamic UAT instructions.
4. **Inherited UI & ReportPortal `5.15.6` boundaries:**
   - **Same-identity global Refresh limitation:** Inherited from `0.6.2`'s Inspector effect dependencies; retained as documented.
   - **ReportPortal `5.15.6` REMOTE iframe `sandbox`:** RP enforces `sandbox="allow-same-origin allow-scripts allow-popups"` (without `allow-top-navigation`). In-app project switches update iframe content cleanly without hijacking plugins, while parent URL hash writes are blocked by RP's iframe sandbox; RP's native project sidebar switches cleanly unmount the iframe.
   - **Large-history project scan cap:** Read-only project history queries (e.g., `superadmin_personal` with `4,071` launches) are bounded to the newest `400` launches (`4/41` pages) and explicitly disclose bounded scan coverage in the UI.
5. **Workplace effectiveness not yet measured:** Release `0.6.3` is approved based on Owner manual UAT and technical/UI/reviewer gates; actual workplace effectiveness will be evaluated during subsequent real usage.

### 4.2 Cross-Launch Search Operational Boundaries (Retained from `v0.6.0`)

> [!WARNING]
> **Multi-user concurrency disclosure:** Under `3` simultaneous active viewers polling at `10–15 s` intervals (`W3b`), the observed `429 search_busy` rejection rate was **`11.11%` (`3 / 27`)**, matching M/G/1/1 Erlang-B (`10.8%`) for `c = 1, queueMax = 0`. Low-concurrency interactive operation is the accepted use profile; general multi-user `RG-02` (`< 5%`) remains deferred.

- Strategy A+ caps at `50` launches / `8,000` estimated items (always admitting `>= 1` newest launch even if `> 8,000` cases, trimming older launches with `estimated_item_budget_exceeded`), `2,000`-launch Anchor Filter horizon, `14d` default / `90d` max window, `10 s` upstream / `12 s` total deadline (`200 partial_coverage` + `nextCursor` on multi-page budget/deadline stops), `SEARCH_MAX_CONCURRENT = 1` (`QUEUE_MAX = 0`), `8 s` heavy abort `DRAIN_HOLD` (RP `5.15.6` emits `0` PostgreSQL `PQcancel` calls), `20`-log / `8 KiB` / `64 KiB` bounded search preview, and Path D `<= 18` launches.
- Unsupported: `1 CPU` RP API or PG under saturated search; `maxLaunches = 200` on single-primary PG; multi-replica BFF in `single-pod` mode (blocked by Helm); ReportPortal `6.x` / `26.1+` (unverified); `Tier XL` (`129,600`) and `Stress` (`300,000`) workloads (unexecuted).
- Local verified container image and exported archive are **`linux/arm64`** only; `x86_64` / `amd64` clusters must rebuild from annotated tag `v0.6.3` with `--platform linux/amd64`.

---

## 5. Architecture & Engineering Rationale

1. **Read-Only Same-Origin Option B:** Uses only Community `GET` APIs with delegated per-viewer Bearer tokens — zero ReportPortal Java/PF4J changes, zero direct PostgreSQL credentials, strict native RBAC inheritance, and non-invasive rollback.
2. **Formal Plugin & Route Continuity:** Both Portfolio (`/portfolio/?embed=rp`, slug `portfolio`) and Project Quality (`/portfolio/?embed=rp&app=project`, slug `project-quality`) load from the single formal `/portfolio/` service and `portfolio-overview` REMOTE plugin manifest.
3. **Bounded Optional Search (Default-Off):** Dual `50`-launch + `8,000`-estimated-item budgets, single-pod `c=1`, `8 s` drain hold, `Recreate` rollout when enabled, fail-closed Helm guards, authz-first execution, and zero query-string logging protect CI ingestion when explicitly enabled. Production Ingress access logs should strip query strings (`$uri`, not `$request_uri`).

---

## 6. Deployment, Rollback, Monitoring & Offline Packaging (`0.6.3`)

### 6.1 Exact Source & Release Artifact References (`0.6.3`)

- **GitHub Repository / Branch:** `https://github.com/SeaFoodKiller/rp-portfolio-dashboard.git` · `v1.1-product-craft`
- **Immutable Release Tag:** **`v0.6.3`** *(annotated tag pointing to the `0.6.3` doc-only release record commit immediately following `buildSourceCommitSha`, with `0`-line delta in `bff/`, `prototype/`, `deploy/`, `seeder/`, `config/`, `fixtures/`)*
- **Actual Build Source Commit (`buildSourceCommitSha`):** `b123d70b0b9542e25e17e287189f5fd84ca7f91e` (integrating Owner-accepted candidate `ebc2e4904a974cd5c6934ff152625c229c973782` and historical evidence index `8cb8e135eca36c039f05cc2961a2d26f4e9c6efa`)
- **Verified Container Image (`linux/arm64`, built from `b123d70`, local Docker + `kind-rp2607` + exported release archive — no remote container registry configured):**
  - Tag: **`rp-portfolio:0.6.3`**
  - Docker Image Config ID (`local_image_id`): `sha256:8361d29c6d2063204a7c4ab6113cf29a36f42fcf929166fa9aa8493107c120b6` (`165,817,098 B`, `linux/arm64`, built `2026-12-19T04:44:32Z`)
  - `kind-rp2607` containerd OCI Import Digest: `sha256:9e5d03bf7c1c67699a5266f2f158e80f2b7788165c30ec606885b68c419ea45d`
  - UI bundle served by `0.6.3` (byte-identical to accepted candidate `ebc2e49`): `assets/index-B1CiWGlq.js` (SHA-256 `d18f98962656fe6edab025f40b2b812b44a63989815392bb968cbaf7148c2aa0`, `910.43 kB` / `272.80 kB` gzip) · `assets/index-DSeortUK.css` (SHA-256 `98e89f7f04ac00f006832ff63f5c971a403005a2f3fa8568ccb46e1240905ab1`, `142.22 kB` / `25.74 kB` gzip) · lazy `ExecutionSearchModal-CeiEUuja.js` (`99.13 kB` / `24.61 kB` gzip)
- **Packaged Release Artifacts (`output/release-0.6.3/` & GitHub Release `v0.6.3` assets):**
  - Packaged Helm Chart: `rp-portfolio-0.3.3.tgz` (`6,580 B`, SHA-256 `5a566ccd1f8c0a87ca28e0e3b48296eeb35584dfb0278061c04fc982b3467887`)
  - Exported `linux/arm64` Image Archive: `rp-portfolio-0.6.3-linux-arm64.tar.gz` (`59,584,834 B`, SHA-256 `49733ddb6f16c15938f6cb0bfb2509fb01a5d541d058bbe3fbb1062817359cdf`)
  - Release Metadata & Checksums: `RELEASE_MANIFEST.json`, `SHA256SUMS.txt`
- **Default-Off Helm Template SHA-256 (`Chart 0.3.3`):** `92188f4d5e8a4645215c1ebe5e463e676a5a14d223c94ce5cf4e54276c7c86b1` (`values.executive.yaml`: `67410a14df34f76e7c368ebc7f58d1a2a17d99f6089284f8c146ac4e2b439163`)
- **Immediate Rollback & Preserved Tags:** **`v0.6.2`** (`7571508`, Chart `0.3.2`, local `rp-2607` Helm rev `67`, `rp-portfolio:0.6.2` `sha256:a038103b55c5...`), `v0.6.0` (`6889e91`), `v0.5.7` (`bfdc56b`), `v0.5.6`, `v1.1.0`, `v1.0.0`
- **Dockerfile / Helm Chart / Manifest:** [deploy/Dockerfile](deploy/Dockerfile) · [deploy/helm/rp-portfolio/Chart.yaml](deploy/helm/rp-portfolio/Chart.yaml) (`0.3.3`) · [deploy/rp-plugin/portfolio-remote-manifest.json](deploy/rp-plugin/portfolio-remote-manifest.json) (`0.6.3`)

### 6.2 Build & Offline Packaging (`0.6.3`)

```bash
# Option A: Build from annotated tag v0.6.3 (native host arch)
git checkout v0.6.3
docker build -f deploy/Dockerfile -t rp-portfolio:0.6.3 .

# Option B: Build for x86_64/amd64 clusters (or air-gapped Node mirror)
docker buildx build --platform linux/amd64 \
  --build-arg NODE_IMAGE=<private-registry>/node:22-alpine \
  -f deploy/Dockerfile -t <private-registry>/rp-portfolio:0.6.3 --load .

# Option C: Load the exported linux/arm64 release archive directly on arm64 hosts
gunzip -c rp-portfolio-0.6.3-linux-arm64.tar.gz | docker load

docker inspect rp-portfolio:0.6.3 --format 'Id={{.Id}} Arch={{.Architecture}} OS={{.Os}} Size={{.Size}}'
```

*(Zero external network dependencies at runtime: Node 22 Alpine, compiled BFF, React UI, and self-hosted Geist fonts are bundled inside the image.)*

### 6.3 Normal Local & Production Installation / Upgrade

- **Formal Local `rp-2607` URLs:**
  - Standalone Portfolio: `http://rp-2607.localhost:18080/portfolio/#/`
  - Standalone Project Quality: `http://rp-2607.localhost:18080/portfolio/?app=project`
  - Real ReportPortal Host (`portfolio-overview` REMOTE plugin): `http://rp-2607.localhost:18080/ui/#<project>/plugin/portfolio` and `http://rp-2607.localhost:18080/ui/#<project>/plugin/project-quality`
  - Health & Dynamic Manifest: `http://rp-2607.localhost:18080/portfolio/healthz` · `http://rp-2607.localhost:18080/portfolio/rp-plugin-manifest.json`
- **Fresh default-off install (all search disabled by default):**
  ```bash
  cp deploy/helm/rp-portfolio/values.pilot.example.yaml /path/to/values.prod.yaml
  # Replace image.repository, ingress.*, upstream.*, portfolio.department, portfolio.streams[]
  # NEVER put RP tokens, API keys, or passwords in values files!

  helm lint deploy/helm/rp-portfolio -f /path/to/values.prod.yaml
  helm upgrade --install rp-portfolio deploy/helm/rp-portfolio \
    --namespace rp-portfolio --create-namespace \
    -f /path/to/values.prod.yaml --history-max 20 --wait --timeout 3m
  ```
- **In-place upgrade preserving existing local `rp-2607` configuration:**
  ```bash
  export KUBECONFIG="$HOME/.kube/rp2607.config"
  docker save rp-portfolio:0.6.3 | docker exec -i rp2607-control-plane ctr --namespace=k8s.io images import -
  helm upgrade rp-portfolio deploy/helm/rp-portfolio \
    -n rp-portfolio --reuse-values --set-string image.tag=0.6.3 --history-max 20 --wait --timeout 3m
  ```
- **REMOTE Plugin Manifest (`portfolio-overview`):** Sidebar URLs (`/portfolio/?embed=rp` and `/portfolio/?embed=rp&app=project`) are unchanged since `0.5.7`; upgrading Helm serves the `0.6.3` UI/BFF immediately. To refresh the displayed version badge in **Administrate → Plugins**, download `GET http://<rp-host>/portfolio/rp-plugin-manifest.json` (`"version": "0.6.3"`) and re-upload as `ADMINISTRATOR`.

### 6.4 Controlled Optional Search Enablement *(Requires Explicit Project Allowlist Authorization)*

1. Ensure `reportportal-api >= 2 CPU / 2 GiB` and `reportportal-postgresql >= 2 CPU / 1 GiB` (2 GiB recommended), and provision `qi-all-default-launches` ([ANCHOR_FILTER_RUNBOOK.md §1](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md)).
2. Enable on an explicitly approved project:
   ```bash
   helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
     --reuse-values --set search.enabled=true \
     --set-string search.allowedProjects="<pilot-project-slug>" \
     --set-string search.expectedAnchorProjects="<pilot-project-slug>" \
     --history-max 20 --wait --timeout 3m
   ```

### 6.5 Emergency Disablement & Immediate `0.6.2` Rollback

```bash
# 1. Disable optional cross-launch search (< 30 s, RollingUpdate, zero 504)
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio \
  --reuse-values --set search.enabled=false --wait --timeout 60s

# 2. Immediate rollback to preserved 0.6.2 release on local rp-2607 (zero DB/RP rollback required)
export KUBECONFIG="$HOME/.kube/rp2607.config"
helm history rp-portfolio -n rp-portfolio
helm rollback rp-portfolio 67 -n rp-portfolio --wait --timeout 120s

# 3. Tag-based rollback to v0.6.2 if Helm history was pruned elsewhere (image rp-portfolio:0.6.2 retained)
mkdir -p /tmp/rp-v062 && git archive v0.6.2 deploy/helm/rp-portfolio | tar -x -C /tmp/rp-v062
helm upgrade rp-portfolio /tmp/rp-v062/deploy/helm/rp-portfolio -n rp-portfolio \
  --reuse-values --set-string image.tag=0.6.2 --wait --timeout 120s
```

---

## 7. Deferred Future Enhancements (Not in `v0.6.3`)

- Overview R6 redesign and TEST-11 first/last/direct-jump pagination controls.
- Automatic interrupted-seed recovery or atomic two-environment UAT ConfigMap orchestration.
- Expanding `SEARCH_MAX_LAUNCHES` (`100`/`200`), `SEARCH_MAX_ESTIMATED_ITEMS` (`> 8,000`), `SEARCH_MAX_CONCURRENT > 1`, general multi-user `RG-02`, distributed coordination, or independent search indexing.
- Multi-architecture registry publishing pipeline and large-scale `Tier XL` / `Stress` performance exploration.

---

## 8. Smoke Checks & Verification Record (`0.6.3`)

```bash
RP_HOST="http://rp-2607.localhost:18080"
curl -sS -o /dev/null -w "/portfolio -> %{http_code}\n" "${RP_HOST}/portfolio"                       # 302 -> /portfolio/
curl -sS -w " -> %{http_code}\n" "${RP_HOST}/portfolio/healthz"                                      # 200 {"status":"ok"}
curl -sS -I "${RP_HOST}/portfolio/" | grep -iE "HTTP/|x-frame-options|content-security-policy"       # 200, SAMEORIGIN, frame-ancestors 'self'
curl -sS -o /dev/null -w "/api/overview (unauth) -> %{http_code}\n" "${RP_HOST}/portfolio/api/overview"             # 401
curl -sS -o /dev/null -w "/executions/search (unauth) -> %{http_code}\n" "${RP_HOST}/portfolio/api/projects/risk/executions/search" # 401
curl -fsS "${RP_HOST}/portfolio/rp-plugin-manifest.json" | grep '"version"'                          # "0.6.3"
```

### Release Verification Summary (`0.6.3` @ `b123d70`, Helm Rev `68`)

| Verification Track | Provenance | Scope & Key Results | Result |
|---|---|---|---|
| **0.6.3 Unit, Typecheck, Build & Rules** | **Newly executed on `b123d70`** | `bff` **`89/89`** (`dist/index.mjs` `636.8 kB`), `prototype` **`216/216`** (`index-B1CiWGlq.js` `910.43 kB`, `index-DSeortUK.css` `142.22 kB`, lazy search modal `99.13 kB` / `24.61 kB` gzip), `latest_rules.py` **`15/15`**, `1,659` synced locale keys × 3 | **PASS** |
| **0.6.3 Helm Chart & Guards (`Chart 0.3.3`)** | **Newly executed on `b123d70`** | `helm lint` **`3/3`**, fail-closed negative guards **`3/3`** (`replicaCount=2`, `maxEstimatedItems=100`, `maxConcurrent=2`), rendered defaults confirm `/portfolio`, `rp-portfolio:0.6.3`, `ENABLE_CROSS_LAUNCH_SEARCH=false`, `SEARCH_ALLOWED_PROJECTS=""` | **PASS** |
| **Formal Local `rp-2607` Deployment & Live Smoke (`Helm Rev 68`)** | **Newly executed on `rp-portfolio:0.6.3` (`sha256:8361d29c...`)** | Pod `rp-portfolio-c4f8f5bdc-whg9z` (`ready=true`); live values diff vs Rev `67` = `image.tag` only (10 formal streams `clearing`/`risk`/`trading` & existing live search setting preserved); `/portfolio` `302`, `/healthz` `200`, `SAMEORIGIN`+CSP, unauth `401`, `/portfolio/rp-plugin-manifest.json` exact static match `"0.6.3"`; real Chrome smoke **5/5 PASS**: formal Portfolio, single-case + opt-in dual-case (`613060`/`613061`), Full Compare `ER-01` roundtrip (`pageSize=25`, `51–75 of 205`, **`scrollDeltaPx=0`**, focus restored), retained `risk` Overview + optional search modal matching live setting, real RP `/ui/` formal plugins (`#clearing/plugin/portfolio` & `#risk/plugin/project-quality`) loading `index-B1CiWGlq.js`, `0` page errors, `0` pod log leaks | **PASS** |
| **QI Craft Functional, Data, UI/UX & Review Gates** | **Reused accepted evidence (`ebc2e49`, byte-identical UI bundle)** | `320/320` automated scenarios (incl. `verify-portfolio-return` `5/5`, `verify-qi-craft-e2e` `10/10`), `DATA-READY` `36/36`, `UI/UX` `PASS` (36 Chrome captures, `0` overflows, `0` console errors), Independent Final Reviewer `PASS` (`9/9` closure), Owner manual UAT **Approved** ([OWNER_RELEASE_DECISION_063.md](docs/evidence/qi-craft-closeout-20261219/OWNER_RELEASE_DECISION_063.md)) | **PASS *(reused)*** |
| **Cross-Launch Search Operating Envelope (`2/2` CPU)** | **Reused accepted evidence (`v0.6.0` `rc3`/`rc4`)** | `W1` `6.38%`, `W2` `0.45%`, `Dense 5L=8k` `8.80%`, `W3a` `0.0%` `429`, `RG-05` `0%` `5xx`, `RG-06` peak `1`, `RG-07` `100%`, `DEF-QA-S21-001` `VERIFIED_FIXED` (`W3b` `11.11%` multi-user disclosed & deferred) | **PASS *(reused)*** |
