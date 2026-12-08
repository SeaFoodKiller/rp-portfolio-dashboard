# V3 Baseline & Staging Verification Record

- **Recorded by:** Lead / Orchestrator
- **Recorded at:** `2026-12-05T20:55:00+08:00`
- **Repository:** `/Users/nick/Documents/rp-portfolio-discovery`
- **Task Source:** [REPORTPORTAL_V3_AGENT_HANDOFF.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/REPORTPORTAL_V3_AGENT_HANDOFF.md)
- **Authorization Gate:** **Stage 1 ONLY (Pre-Implementation — Stop Point 1).** Zero production source files modified.

---

## 1. Git & Working Tree Check

| Item | Handoff Reference (`2026-12-05`) | Observed Now (`2026-12-05 20:54 +08:00`) | Match / Delta |
|---|---|---|---|
| Branch | `v1.1-product-craft` | `v1.1-product-craft` | Exact match |
| `HEAD` commit | `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` | `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` | Exact match |
| `origin/v1.1-product-craft` | `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` | `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` | Exact match |
| Tag at `HEAD` | `v0.5.7` | `v0.5.7` | Exact match |
| Modified tracked files | None (`0`) | None (`0`) | Exact match |
| Untracked: `output/find-test-executions-discovery/` | Present | Present (preserved untouched) | Exact match |
| Untracked: Discovery `.zip` archive | Mentioned (`discovery 目录及 ZIP`) | **Not present** (`no matches found: output/*.zip`) | **Minor discrepancy** (no ZIP found on disk) |
| Untracked: `output/reportportal-tech-talk/` | Present | Present (preserved untouched) | Exact match |
| Untracked: `tools/quality-simulator/` | Present | Present (preserved untouched) | Exact match |
| Untracked: `output/REPORTPORTAL_V3_AGENT_HANDOFF.md` | Handoff file itself | Present (`14,761 B`, preserved untouched) | New input file |
| Pre-existing `output/find-test-executions-v3/` | Suggested output root | Empty dirs `prototype/` & `qa/evidence/` (`20:45–20:46`) from prior halted turn | Populated in this run |

---

## 2. Isolated Local Staging Check (Read-Only)

| Check / Component | Handoff Reference | Observed Now | Status |
|---|---|---|---|
| `GET http://rp-2607.localhost:18080/api/info` | `5.15.6`, branch `rc/5.15.6-5a23b218c5919b10717bbceef959804894f5d06e` | HTTP `200`, `reportportal/service-api` `5.15.6`, `rc/5.15.6-5a23b218c5919b10717bbceef959804894f5d06e` | Match |
| `GET http://rp-2607.localhost:18080/portfolio/healthz` | `ok` | HTTP `200`, `{"status":"ok"}` | Match |
| Portfolio pod & image | `rp-portfolio:0.5.7` | `rp-portfolio-658c8787cf-bft27` (`Running`, `rp-portfolio:0.5.7`) | Match |
| Portfolio Helm release | Chart `0.2.1`, Revision `18` | `rp-portfolio-0.2.1`, Revision `18`, `deployed`, App `0.5.7` | Match |
| ReportPortal UI | `5.15.6` | `reportportal/service-ui:5.15.6` (`Running`) | Match |
| ReportPortal Auth (`uat`) | `5.15.2` | `reportportal/service-authorization:5.15.2` (`Running`) | Match |
| ReportPortal Analyzer | — | `reportportal/service-auto-analyzer:5.15.6` (`Running`) | Running |
| ReportPortal Index / Jobs | — | `service-index:5.15.2` / `service-jobs:5.15.3` (`Running`) | Running |
| ReportPortal OpenSearch | — | `opensearchproject/opensearch:3.9.0` (`Running`) | Running |
| PostgreSQL | `18.6` | `docker.io/postgres:18.6` (`Running`) | Match |
| ReportPortal Helm release | — | `reportportal-rich-experience-1.3.1`, Rev `2`, `deployed`, App `26.0.7` | Running |
| `rp-traefik` Helm release | *(not noted in handoff)* | Chart `traefik-41.7.1`, Rev `1`, **`status: failed`** (pod `rp-traefik-59bb4b698b-85pvt` `Running`, `docker.io/traefik:v3.7.14`) | **Discrepancy noted** (pre-existing since `2026-10-31`; ingress serves HTTP `200`) |
| Local Cucumber SDK dir *(from discovery)* | Discovery ref mentioned `2.0.4` | Local dir is `crr-2.0.2` (`2.0.4` absent locally) | Prior discrepancy retained |

---

## 3. Local Tooling Verified for V3 Verification

- **Google Chrome:** `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome` — version **`158.0.8127.108`**
- **Playwright:** `playwright-core` resolved at `/Users/nick/node_modules/playwright-core/index.js`
- **Node / npm:** `/Users/nick/.volta/bin/node`, `/Users/nick/.volta/bin/npm`
- **Python 3:** `/usr/local/bin/python3`
- **Kubernetes CLI:** `/usr/local/bin/kubectl`, `/opt/homebrew/bin/helm` (with `KUBECONFIG=~/.kube/rp2607.config`)

---

## 4. Prior Baseline Test Evidence Note

Per handoff record (unchanged commit `bfdc56b`, zero tracked modifications):
- `bff/`: `43/43` Vitest passed; typecheck & build passed.
- `prototype/`: `155/155` Vitest passed; typecheck & build passed (known React SSR `useLayoutEffect` & Vite bundle-size warnings).
- **Important caveat:** Those baseline results reflect `v0.5.7` **before** V3 implementation. They do **NOT** verify V3 search behavior, real non-admin RBAC (`MEMBER`/`CUSTOMER`/`PROJECT_MANAGER`/`OPERATOR`), PostgreSQL query cancellation/`statement_timeout`, CI ingestion throughput soak, or staging release gates.

---

## 5. V2 Visual Inspection Snapshot (Why V2 Failed Human Acceptance)

Direct inspection of `output/find-test-executions-discovery/design/screenshots/proto_v2_*.png` vs live `0.5.7` (`01_overview_clearing_light_1440.png`, `02_failures_clearing_light_1440.png`, `06_evidence_inspector_light_1440.png`) immediately surfaced four structural flaws addressed by V3:

1. **Filters crush results vertically:** In `proto_v2_dark_zhTW_1440.png`, expanding the top filter slab inside the centered modal consumes ~60% of modal height, leaving only **~1.5 visible table rows** at `1440×900` (and practically unusable at `1280×720`).
2. **Wasted horizontal viewport:** Centered modal margins discard ~280 px horizontally at `1440px` (even more at `1728px` and `1920px`), compressing scenario titles and attribute tags.
3. **Internal engineering copy in user-facing UI:** Raw backend tuning details (e.g. `P95 ~2.7 s`, post-filter internals, `single-CPU databases`) appeared inside primary filter/error surfaces.
4. **Row click & Dashboard context mutation:** Heavy repeated `Inspect execution` buttons occupied table width, and V2's primary action switched the Dashboard's Anchor Launch / Scope rather than opening the exact execution detail directly while preserving `Workspace`, `Scope`, `Anchor Launch`, `Baseline`, and shared filters.

---

## 6. Code Spot-Check Confirmed

- `bff/src/auth.ts:107-110`: Confirmed `authorizeProjectViewer` computes `authScopeKey` solely from `{ login: user.userId, project, assigned: assignedList }` — **omitting** `user.userRole` and `user.assignedProjects[project].projectRole`. Closed in V3 contract (`contract/BACKEND_CONTRACT_V3.md`).
