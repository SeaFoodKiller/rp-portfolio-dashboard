# Product Contract — Find Test Executions Discovery

> **Status:** Active Pre-Implementation Discovery Contract (Enforced by Lead Agent — Orchestrator)  
> **Discovery Package Root:** `output/find-test-executions-discovery/`  
> **Date:** 2026-12-05

---

## 1. Verified Baseline Snapshot

Recorded directly from local workspace and live sandbox prior to starting specialist investigations:

| Dimension | Verified Value |
|---|---|
| **Repository** | `NickYin0125/rp-portfolio-dashboard` (`/Users/nick/Documents/rp-portfolio-discovery`) |
| **Branch** | `v1.1-product-craft` |
| **Exact Commit SHA** | `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`bfdc56b`) |
| **Release Tag / App Version** | `v0.5.7` / `0.5.7` (Helm Chart `rp-portfolio` `0.2.1`, Helm Revision `18`, pod `rp-portfolio-658c8787cf-bft27`, `rp-portfolio:0.5.7` `sha256:286fdccb92e1…`) |
| **Includes Subsequent Fixes?** | Yes — includes `SCALE-01` (paginated BFF `/item/history`, `c=2`, `maxPages=30`, `historyCache`, partial-history disclosure) and `SCALE-02` (`overflow-wrap: anywhere` on `.pj-case-display` / `.pj-case-title`) |
| **Live ReportPortal Origin** | `http://rp-2607.localhost:18080/ui/` (ReportPortal `26.0.7`) |
| **Deployed `service-api`** | `reportportal/service-api:5.15.6` — branch/commit `rc/5.15.6-5a23b218c5919b10717bbceef959804894f5d06e` (Java 21, Spring Boot `3.5.16`, jOOQ `3.19.18`) |
| **Deployed `service-ui`** | `reportportal/service-ui:5.15.6` (`rc/5.15.6`, built `2026-10-02`) |
| **Deployed `service-authorization`** | `reportportal/service-authorization:5.15.2` (`087f9d0a028106efb9026f6aa0ab10629fa5fc75`) |
| **Deployed `commons-dao`** | **`com.epam.reportportal:commons-dao:5.15.8`** (verified in `service-api@5a23b218.../build.gradle`, `commons-bom:5.15.2`) |
| **Deployed PostgreSQL** | `postgres:18.6` (`reportportal-postgresql-0`, limits: `1 CPU`, `1 GiB` RAM) |
| **API Pod Limits** | `reportportal-api`: limits `1 CPU`, `2 GiB` RAM (requests `500m`, `1 GiB`) |
| **Local ReportPortal Cucumber SDK** | Local repo contains `/Users/nick/Documents/crr-2.0.2` (`2.0.2`); prompt references `2.0.4` (discrepancy explicitly noted — `2.0.4` not present locally) |
| **Host Hardware** | Apple M1 Pro, 8 CPUs, 16 GiB RAM (Docker: 8 CPUs, ~11.67 GiB RAM, ~18 GiB free host disk) |
| **Authorized Sandbox User** | `nick` (originally `USER`, promoted to `ADMINISTRATOR` by user on `2026-12-05` to create `qi-fte-poc`) — assigned `PROJECT_MANAGER` on `clearing` (58 launches, 1 saved filter), `nick_personal` (14), & `qi-fte-poc` (0); `MEMBER` on `risk` (49), `trading` (57), `qi-ui-stress-validation` (4 × 2,000 = 8,000 cases). **Security note:** Never treat `nick`'s `ADMINISTRATOR` role as a substitute for non-admin viewer isolation; verify non-admin `@PreAuthorize` rules in upstream source + BFF `ADMIN_SEE_ALL_PROJECTS=false` enforcement. |
| **Authorized Disposable POC Project** | **`qi-fte-poc`** (`projectId: 8`, `INTERNAL`, created `2026-12-05`, 0 baseline launches; progressive tier ceiling: `S → M → L` with resource safety stop) |

---

## 2. Core Product Principle

> **Find Test Executions locates. Project Dashboard diagnoses. Portfolio Dashboard governs. Native ReportPortal manages and aggregates.**

This is a **pre-implementation discovery, design, and technical feasibility exercise**. The final decision may honestly be **`GO`**, **`CONDITIONAL GO`**, or **`NO-GO`**. Neither specialist subagent may assume implementation is predetermined or unilaterally expand product scope.

---

## 3. Non-Negotiable Constraints

### 3.1 Feature Positioning

- **IS:** A project-level discovery utility, lightweight search & navigation entry point, temporary interaction surface, and bridge into existing diagnostic Workspaces / Evidence Inspector (or native ReportPortal when excluded from governed diagnostics).
- **IS NOT:** A fifth Project Dashboard Workspace, a third independent Quality Intelligence product, a replacement for ReportPortal Native, a generic BI/reporting tool, or a new aggregated diagnostic model.

### 3.2 Analysis & Identity Integrity

- **Strictly forbidden:** Logical Launches, Cycle-level Failure Lifecycle, Multi-launch Compare Matrix, cross-launch virtual Anchor Launches, new Test Case Identity semantics, changes to existing baseline selection rules, changes to existing Stability calculations.
- **Physical execution identity:** Every search result represents an **individual test execution instance** identified minimally by:
  - `project` (Project identity)
  - `launchId` (Physical Launch ID)
  - `itemId` (Physical Test Item ID)
- `testCaseId` is a searchable **logical** identity, NEVER the unique row key of an execution instance. Multiple executions sharing the same `testCaseId` MUST remain separate search results.
- **Statistical leaf predicate (default unless evidence dictates otherwise):**
  ```typescript
  item.hasStats === true
  && item.hasChildren === false
  && item.statistics.executions.total === 1
  ```
- **Decision Integrity on completeness:** Incomplete or bounded searches MUST NEVER appear as complete result sets. Unavailable totals or facet counts MUST NEVER be fabricated.

### 3.3 Product Scope Restrictions

- **Strictly forbidden:** New permanent navigation tabs, Daily Cycle pass-rate dashboards, new quality trend charts, user-configurable table layouts, custom metric definitions, arbitrary hierarchy configuration, separate saved-search management, or new infrastructure (OpenSearch/Logstash/new indexing services).
- **Domain neutrality:** Must remain useful to projects outside financial clearing. NEVER hardcode `Instrument Type`, `Daily Cycle`, or clearing-specific terminology into the generic product contract or UI labels (clearing terms appear ONLY as representative discovered sample data/examples).
- **Existing design standards:** Support `en` (`en-GB`), `zh-CN`, and `zh-TW` (Hong Kong FinTech register), Light and Dark themes, and existing Compact / Comfortable display density preferences.

### 3.4 Task Amendment — Existing Search Component Integration

The existing Project Dashboard already exposes a shared contextual search box (`pj-global-search`) in `prototype/src/project/components/ProjectChrome.tsx` with `/` keyboard activation and `shared.q` state.

- **Agent A (UI/UX)** MUST independently inspect `ProjectChrome.tsx` and evaluate all three entry-point integration patterns:
  1. Extending the existing `pj-global-search` component with an explicit search-scope selector.
  2. Adding a progressive `"Search across launches"` action triggered from the existing contextual search.
  3. Retaining a separate discovery entry point ONLY if usability evidence proves integration creates unacceptable ambiguity.
  - Prefer a **single visible search entry point** where practical.
  - Preserve instant local contextual filtering and existing `/` keyboard activation.
  - NEVER silently change the existing search scope or meaning.
- **Agent B (Engineering)** MUST independently inspect and document `ProjectChrome.tsx`, `ProjectApp.tsx`, `state.ts`, `matchesSharedFilters()`, `shared.q` propagation across all 4 Workspaces, keyboard shortcuts, and URL state synchronization.
  - Cross-launch search MUST maintain completely independent search state, request lifecycle, pagination, cancellation, and error handling.
  - Opening or running cross-launch search MUST NOT mutate `shared.q`, `shared.attrs`, Anchor Launch, Baseline, Scope, or active Workspace.
  - Closing without navigating MUST restore the exact prior diagnostic context.

---

## 4. Multi-Agent Organization & Mandatory Handoffs

| Role | Subagent | Primary Ownership |
|---|---|---|
| **Lead Agent** | Orchestrator (this session) | Product Contract enforcement, handoff coordination, conflict resolution, `joint-review/` consolidation, `FINAL_DECISION.md`, `IMPLEMENTATION_BACKLOG.md`, `README.md` |
| **Agent A** | `fte-ui-ux-designer` | `design/` (UI audit + real screenshots, UX research, interaction design, component spec, state matrix, visual acceptance checklist, initial v1 & revised v2 interactive HTML prototype) |
| **Agent B** | `fte-backend-engineer` | `engineering/` (architecture review, API feasibility & capability matrix, upstream `service-api@5.15.6` & `commons-dao` verification, Saved Filter strategy, data correctness, progressive S→M→L POC & `BENCH-01..20`, security review, query contract, integration feasibility, risk register) |

### Handoff Gates

1. **Handoff 1 — Design Requirements (`joint-review/HANDOFF_1_DESIGN_REQUIREMENTS.md`):** Agent A delivers prioritized (`Must Have` / `Should Have` / `Optional` / `Out of Scope`) journeys, queries, filters, metadata fields, result display, latency expectations, and navigation needs — plus initial HTML prototype `design/prototype/index_v1_initial.html` (pre-constraint baseline).
2. **Handoff 2 — API Constraints (`joint-review/HANDOFF_2_API_CONSTRAINTS.md`):** Agent B delivers verified query operators, filter combinations, scope bounds, pagination semantics, completeness/count guarantees, measured benchmark latencies, authorization constraints, Saved Filter findings, and navigation integration gaps.
3. **Handoff 3 — Cross Review (`joint-review/CROSS_AGENT_REVIEW.md` & `DESIGN_ENGINEERING_TRACEABILITY.md`):** Agent A revises `design/` + builds final `design/prototype/index.html` grounded strictly in verified capabilities; Agent A critiques engineering usability impact; Agent B audits the prototype for mock-only/unverified claims; every visible capability is classified `Verified` / `Conditional` / `Mock-only` / `Unsupported`.

---

## 5. Execution & Safety Restrictions

- **Zero edits** to production source (`prototype/`, `bff/`, `deploy/`, `config/`, `seeder/`, `CURRENT_RELEASE.md`, `RELEASE_MANIFEST.json`).
- **Zero production Docker image builds**, version bumps, or new releases.
- **Zero load-testing or writes** on active sandbox projects (`clearing`, `risk`, `trading`, `nick_personal`, `qi-ui-stress-validation`).
- **Zero mutations** to existing user Saved Filters (e.g., `clearing`'s 1 existing filter).
- **Zero hardcoded/logged secrets** (passwords, Bearer tokens, API keys) anywhere in docs, scripts, prototypes, screenshots, or `sanitized-api-responses/`.
- **Zero fabricated metrics**; any unexecuted tier (`XL`, `Stress`, or early-stopped `L`) MUST be explicitly recorded as unexecuted.
