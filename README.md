# ReportPortal Quality Intelligence Suite (Portfolio Overview + Project Quality)

> **Current Frozen Release:** **Quality Intelligence Suite V1.2** · Application **`0.6.3`** (annotated tag **`v0.6.3`**, **Owner UAT completed; approved for `0.6.3` release**) · Helm Chart **`rp-portfolio` `0.3.3`** · REMOTE Plugin Manifest **`0.6.3`** · Cross-Launch Execution Search ships **disabled by default** in repository Chart values (`search.enabled=false`, `search.allowedProjects=""`) · Tested on **ReportPortal `26.0.7` (`5.15.6`)** · Locales: `en`, `zh-CN`, `zh-TW` (Hong Kong)
>
> **Immediate Rollback Baseline & Preserved Releases:** **`v0.6.2`** (`7571508`, Helm Chart `0.3.2`, local image `rp-portfolio:0.6.2`, `rp-2607` Helm rev `67`) · **`v0.6.0`** (`6889e91`, Chart `0.3.0`) · **`v0.5.7`** (`bfdc56b`, Chart `0.2.1`)
>
> **Authoritative Release & Deployment Entry Points:**
> - **[CURRENT_RELEASE.md](CURRENT_RELEASE.md)** — Authoritative `0.6.3` release notes, accepted limitations, frozen search operating envelope, Helm deployment, offline packaging, and immediate `0.6.2` rollback guide.
> - **[RELEASE_MANIFEST.json](RELEASE_MANIFEST.json)** — Machine-readable `0.6.3` metadata, build source SHA, image/chart artifact checksums, deployment verification, and Owner acceptance record.
> - **[OWNER_RELEASE_DECISION_063.md](docs/evidence/qi-craft-closeout-20261219/OWNER_RELEASE_DECISION_063.md)** — Owner UAT approval receipt superseding historical closeout `PENDING` status and recording accepted operational boundaries.
> - **[PORTFOLIO_DASHBOARD_MANUAL.md](docs/PORTFOLIO_DASHBOARD_MANUAL.md)** — Chinese user, CI contract, configuration, and operations guide.
> - **[ANCHOR_FILTER_RUNBOOK.md](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md)** — Anchor Saved Filter provisioning, sizing guardrails, CI-impact monitoring, and `< 30 s` kill-switch / rollback runbook.

| Artifact | Value / Path |
|---|---|
| Repository | `https://github.com/SeaFoodKiller/rp-portfolio-dashboard` |
| Product / Application Version | Quality Intelligence Suite V1.2 / `0.6.3` *(Owner-accepted Portfolio A/B & Project A/B craft release; Cross-Launch Search default-off in Chart)* |
| Release Tag / Branch | `v0.6.3` / `v1.1-product-craft` |
| Build Source Commit | `b123d70b0b9542e25e17e287189f5fd84ca7f91e` *(promoted from accepted candidate `ebc2e49`)* |
| Immediate Rollback Baseline | `v0.6.2` (`7571508`, Helm Chart `0.3.2`, `rp-portfolio:0.6.2`, local `rp-2607` Helm rev `67`) |
| Container Image (`linux/arm64`) | `rp-portfolio:0.6.3` (`deploy/Dockerfile`, Node 22 Alpine; rebuild with `--platform linux/amd64` for x86_64 clusters) |
| Helm Chart | [deploy/helm/rp-portfolio/](deploy/helm/rp-portfolio/Chart.yaml) (`version: 0.3.3`, `appVersion: "0.6.3"`) |
| REMOTE Plugin Manifest | [deploy/rp-plugin/portfolio-remote-manifest.json](deploy/rp-plugin/portfolio-remote-manifest.json) (`id: "portfolio-overview"`, `version: "0.6.3"`, dynamic `GET /portfolio/rp-plugin-manifest.json`) |
| Formal Runtime Endpoints | UI `/portfolio/`, Project `/portfolio/?app=project`, Health `/portfolio/healthz`, API `/portfolio/api/*`, Port `8090` |
| Acceptance & Operations Docs | [0.6.3 Owner Release Decision](docs/evidence/qi-craft-closeout-20261219/OWNER_RELEASE_DECISION_063.md), [Historical QI Craft Closeout Evidence](docs/evidence/qi-craft-closeout-20261219/EVIDENCE_INDEX.md), [Operations Manual (ZH)](docs/PORTFOLIO_DASHBOARD_MANUAL.md), [Anchor Filter & Kill-Switch Runbook](output/find-test-executions-v3/stage2/ANCHOR_FILTER_RUNBOOK.md) |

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
