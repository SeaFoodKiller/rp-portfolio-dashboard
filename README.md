# ReportPortal Quality Intelligence Suite (Portfolio Overview + Project Quality)

> **Final Release Candidate (Awaiting Release & Pilot Authorization):** **Quality Intelligence Suite V1.2** · Candidate **`0.6.0-rc4`** (preparing `v0.6.0`; official tag NOT published) · Helm Chart **`rp-portfolio` `0.3.0-rc.4`** · REMOTE Plugin Manifest **`0.6.0-rc4`** · Cross-Launch Execution Search ships **disabled by default** (`search.enabled=false`, `search.allowedProjects=""`) · Tested on **ReportPortal `26.0.7` (`5.15.6`)** · Locales: `en`, `zh-CN`, `zh-TW` (Hong Kong)
>
> **Active Frozen Production / Rollback Baseline:** **`v0.5.7`** (annotated tag `v0.5.7`, `bfdc56b`, Helm Chart `0.2.1`, local image `rp-portfolio:0.5.7`)
>
> **Authoritative Release & Deployment Entry Points:**
> - **[CURRENT_RELEASE.md](CURRENT_RELEASE.md)** — Authoritative release notes, frozen operating envelope, supported scenarios, known limitations, architecture rationale, Helm deployment, pilot enablement, monitoring, and rollback guide.
> - **[RELEASE_MANIFEST.json](RELEASE_MANIFEST.json)** — Machine-readable release candidate metadata, provenance, frozen envelope, and verification record.
> - **[ANCHOR_FILTER_RUNBOOK.md](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md)** — Anchor Saved Filter provisioning, sizing guardrails, CI-impact monitoring, and `< 30 s` kill-switch / rollback runbook.

| Artifact | Value / Path |
|---|---|
| Product / Candidate Version | Quality Intelligence Suite V1.2 / `0.6.0-rc4` *(preparing `v0.6.0`; frozen commit `808b1e8`; official tag NOT published)* |
| Active Frozen Rollback Baseline | `v0.5.7` (`bfdc56b`, Helm Chart `0.2.1`, `rp-portfolio:0.5.7`) |
| Branch / Container Image | `v1.1-product-craft` / `rp-portfolio:0.6.0-rc4` (`deploy/Dockerfile`, Node 22 Alpine) |
| Helm Chart | [deploy/helm/rp-portfolio/](deploy/helm/rp-portfolio/Chart.yaml) (`version: 0.3.0-rc.4`, `appVersion: "0.6.0-rc4"`) |
| REMOTE Plugin Manifest | [deploy/rp-plugin/portfolio-remote-manifest.json](deploy/rp-plugin/portfolio-remote-manifest.json) (`version: "0.6.0-rc4"`, dynamic endpoint `GET /portfolio/rp-plugin-manifest.json`) |
| Runtime Endpoints | UI `/portfolio/`, Health `/portfolio/healthz`, API `/portfolio/api/*`, Port `8090` |
| Acceptance & Operations Docs | [V1.2 Search Acceptance Package](output/find-test-executions-v3/README.md), [Anchor Filter & Kill-Switch Runbook](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md), [Operations Manual (ZH)](docs/PORTFOLIO_DASHBOARD_MANUAL.md), [V1.1 Final Summary](output/ui-polish/acceptance/) |

---

## Historical Discovery Pack (2026-11-24 Baseline)

Brief: `ReportPortal_Portfolio_Overview_Agent_Feasibility_Brief.md` · Target: `http://rp-2607.localhost:18080/ui/` · Date: 2026-11-24

**Outcome:** Recommend **Option B, staged towards B-hybrid**: a same-origin, read-only Portfolio BFF that uses each viewer's own RP session. **Option A-full is rejected at the security gate.** See [08_RECOMMENDATION.md](08_RECOMMENDATION.md).

Headline findings:

* The deployment is product **26.0.7**, but its services are **5.15.x** (api/ui 5.15.6). It is not 26.1 / 6.0.0, which public docs and `plugin-template` HEAD target.
* `/launch/latest` = one launch per **name** (max `number`). With dynamic CI names it is not a "latest regression".
* Plugin `adminPage` is admin-only, `projectPage` is per-project, and there is no org page. Plugin backend commands do not receive the caller's identity.
* CSP `'self'` + `X-Frame-Options: DENY` + closed CORS → the only workable shape is a same-origin path plus a BFF.
* RP has **no read-only credential**. Delegated viewer-token reads avoid needing one for the MVP.
* Current data has **no stream, env, run-type or business-date metadata**. CI must add `pf.*` attributes; no SDK change is needed.

| # | File | Content |
|---|---|---|
| 1 | [01_ENVIRONMENT_BASELINE.md](01_ENVIRONMENT_BASELINE.md) | URLs, versions, deployment and browser boundaries, BLOCKED checks |
| 2 | [02_API_DISCOVERY.md](02_API_DISCOVERY.md) | Endpoint inventory, sanitized evidence, filter semantics, metadata gaps |
| 3 | [03_OPTION_A_NATIVE_PLUGIN.md](03_OPTION_A_NATIVE_PLUGIN.md) | Extension points, PF4J contract, toolchain drift, PoC-A1–A4 |
| 4 | [04_OPTION_B_PORTFOLIO_SERVICE.md](04_OPTION_B_PORTFOLIO_SERVICE.md) | Topology, auth gate, query strategy, deployment footprint |
| 5 | [05_DATA_CONTRACT_AND_LATEST_RULES.md](05_DATA_CONTRACT_AND_LATEST_RULES.md) | `pf.*` contract, selection policy, KPIs, health rules, P01–P12 results |
| 6 | [06_UX_WIREFRAME.md](06_UX_WIREFRAME.md) | Level 1–3 wireframes (illustrative numbers), data mapping |
| 7 | [07_DECISION_MATRIX.md](07_DECISION_MATRIX.md) | Gate + weighted scores (A 2.40 · B 3.45) with confidence |
| 8 | [08_RECOMMENDATION.md](08_RECOMMENDATION.md) | Decision, risks, observed vs inferred, gates, MVP tasks, approvals |
| 9 | [EVIDENCE_INDEX.md](EVIDENCE_INDEX.md) | EV01–EV39 with level, source and observation |
| — | [prototype/](prototype/README.md) | Interactive frontend prototype (React 18.2, demo data), design rationale, interaction review, self-critique, screenshots |

Re-run the rules check (offline, no credentials):

```bash
python3 -I tools/latest_rules.py fixtures/acceptance_fixtures.json
```
