# Checkpoint 2 (Stop Point 2) — Stage 2 Release Acceptance Package: Find Test Executions MVP

> **GOVERNANCE STATUS: `CHECKPOINT 2 (STOP POINT 2) — PENDING HUMAN RELEASE ACCEPTANCE · PILOT / PRODUCTION RELEASE NOT AUTHORIZED`**  
> **Document ID:** `QI-FTE-V3-CP2-001` · **Version:** `1.0.0-stage2-rc2` · **Date:** `2026-12-06` *(staging completed `16:12Z` / `2026-12-07 00:12 +08:00`)*  
> **Overall Readiness Recommendation:** **`HOLD / CONDITIONAL`** *(`83 / 84` cases PASS · `6 / 7` gates PASS · **`1` FAIL hard gate: `RG-01` / `TC-STG-004` `14.47% > 10.0%` on `1 CPU` saturation**)*  
> **Non-Delegability Notice:** Per [REPORTPORTAL_V3_AGENT_HANDOFF.md](../../REPORTPORTAL_V3_AGENT_HANDOFF.md#L8), automated builds, QA tests, and UX verification **CANNOT** authorize opening a Controlled Pilot or Production release. **Only an explicit confirmation message from the initiating user unlocks pilot activation.**  
> **Sign-Off Ledger (Stop Point 2 Unsigned / Pending):** [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md) (`5.0.0-cp2-pending`)

---

## 1. Executive Summary — Both Sides Presented Honestly

| What Passed (`83 / 84` Cases · `6 / 7` Gates · `0` Functional / Security / UX Defects) | Single Failing Hard Gate (`1 / 84` Cases · `1 / 7` Gates) |
|---|---|
| • **`19 / 19` live Chrome `158` UX cases PASS** (incl. real embedded ReportPortal `5.15.6` sandboxed iframe, `44/44` L & `43/43` D WCAG AA, `UX-POLISH-01` resolved, `0` flag-off leakage).<br>• **`10,854 / 10,854` exact tuple reconciliation** (`13/13` queries, `149` pages, `0` missing/extra/dup/inversions/leaks).<br>• **`7 / 7` real non-admin RBAC roles** (`PM`, `MEMBER`, `CUSTOMER`, `OPERATOR` Path D, `UNASSIGNED`, demotion `409`, revocation `403`).<br>• **`TC-STG-003` PG disconnect `DRAIN_HOLD` PASS:** residual `918–1,195 ms` vs **`8,000 ms`** hold (**`6.7×` headroom**).<br>• **`RG-02` `429` `4.23%` prim / `4.94%` comb `< 5.0%`** · **`RG-03` `195.64 ms ≤ 3 s`** · **`RG-04` `1,097.99 ms ≤ 8 s`** · **`RG-05` `0.0%` `5xx`** · **`RG-06` peak `1` active SQL** · **`RG-07` `100.0%` write read-back** (`23,411/23,411` `rc2` + `39,217/39,217` `rc1`). | • **`TC-STG-004` / `RG-01` (`<= 10.0%` CI ingestion throughput drop): `FAIL`.**<br>• Improved **`−7.14 pp`** from `21.61%` (`rc1`, `200L`) → **`14.47%` (`rc2`, `50L`, `CV = 1.19%`)**, pair 1 `15.26%` / pair 2 `13.67%` — **still `+4.47 pp` over `10.0%`**. *(Never softened or disguised!)*<br>• **Exact root cause:** `2` tight-loop CI writers saturated `100%` of the single **`1 CPU` API / `1 CPU` PostgreSQL `18.6`** sandbox (`224 wr/s`) while continuous synthetic searches ran **`~40 searches/min` (`0.65 rps`, `~29%` read duty cycle)** — mathematically displacing `~14.5%` CPU-bound writes. |

---

## 2. Release Artifact, Build & Staging Posture

| Item | Verified Value |
|---|---|
| **Base Git Commit / Release Freeze** | `v1.1-product-craft` @ `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`v0.5.7` untouched in `CURRENT_RELEASE.md`, `RELEASE_MANIFEST.json`, `Chart.yaml`, `package.json`; **uncommitted working tree pending Checkpoint 2**) |
| **Staging Candidate Image** | **`rp-portfolio:0.6.0-rc2`** · `sha256:600c74478388f32808804389d0792ca2c77a65671eefc454d284b32bb1f120d4` · **`165,654,795 B`** |
| **Current Live Staging State** | **Helm Rev `27`** · pod `rp-portfolio-545958f8cb-vmzvk` · **RESTORED TO DEFAULT-OFF** (`search.enabled=false`, `search.allowedProjects=""`, `404 search_feature_disabled` verified, `Cache-Control: private, no-store`). *(`rc2` QA/UX ran on Rev `26`, pod `rp-portfolio-c6c4f8998-29cxt`.)* |
| **Rollback Baseline** | Frozen **`v0.5.7`** intact at **Helm Rev `18`** (`helm rollback rp-portfolio 18 -n rp-portfolio --wait`) |
| **Upstream Cluster (`kind-rp2607`)** | `service-api:5.15.6` (`1 CPU / 2 GiB`), `service-authorization:5.15.2`, `service-ui:5.15.6`, `postgres:18.6` (`1 CPU / 1 GiB`), Traefik `v3.7.14` (`--accesslog` off) |
| **Independent Local Verification (`rc2`)** | `bff/`: `typecheck` ok · **`74/74`** Vitest (`31/31` search) · build `631.6 kb` · `prototype/`: `typecheck` ok · **`178/178`** Vitest (`23/23` search, `1` pre-existing SSR warning) · lazy **`ExecutionSearchModal`** **`30.02 kB` gzip JS** (`117.88 kB` raw) + **`9.13 kB` gzip CSS** (`50.69 kB` raw) · `helm lint` `0` failures (`3/3`) |

**Changed / Added Production Modules (Read-Only BFF · Zero New Infra):**
- **BFF:** `bff/src/search/*` (`anchorFilter`, `concurrencyGate`, `config`, `errors`, `normalize`, `service`, `sessions`, `urlBuilder`, `validation`), `bff/src/{auth,config,index,rpClient,server}.ts`, `bff/src/project/{leafSelector,service}.ts`, `bff/src/__tests__/executionSearch.test.ts` (`0` write methods, `0` banned Path A/E endpoints).
- **Frontend:** `prototype/src/domain/{searchTypes,projectTypes}.ts`, lazy `ExecutionSearchModal.tsx`, `SearchEvidencePane.tsx`, `searchLogic.ts`, `searchApi.ts`, `search.css`, `en`/`zh-CN`/`zh-TW` (**`1,540 / 1,540 / 1,540` keys**), `ProjectApp.tsx`, `EvidenceInspector.tsx`, `FailuresWorkspace.tsx`, `ProjectChrome.tsx`, `project.css`, `prototype/src/project/__tests__/*` (`0` `<form>`, `0` storage persistence, `0` prototype harness strings).
- **Deploy:** `deploy/Dockerfile`, `deploy/helm/rp-portfolio/{templates/deployment.yaml,values.yaml,values.executive.yaml,values.pilot.example.yaml}`.

---

## 3. Release Gates (`RG-01..07`) & Verification Suite Summary

### 3.1 Mandatory Release Gates (`0.6.0-rc1` → `0.6.0-rc2` · `6 / 7 PASS · 1 FAIL`)

| Gate | Threshold | `0.6.0-rc1` (`200L`, `hold=5s`) | **`0.6.0-rc2` (`50L`, `hold=8s`)** | **`rc2` Verdict** |
|---|---:|---|---|---:|
| **RG-01** CI ingestion drop | `<= 10.0%` | `21.61%` (`CV=7.44%`) — `FAIL` | **`14.47%`** (`15.26%` / `13.67%`, **`CV=1.19%`**, `101.68 → 86.97 leaves/s`, `223.75 → 191.38 wr/s`) | **`FAIL`** |
| **RG-02** Normal `429` rate | `< 5.0%` | `11.76%` prim / `21.31%` comb — `FAIL` | **`4.23%` prim** (`3/71`) / **`4.94%` comb** (`4/81`, `0.06 pp` margin w/ `12 s` U2) | **`PASS`** |
| **RG-03** Tier L 1st-page `P95` | `<= 3,000 ms` | `376.37 ms` — `PASS` | **`195.64 ms`** (`15.3×` under gate; `LAT-01..05`) | **`PASS`** |
| **RG-04** Complex query `P95` | `<= 8,000 ms` | `6,037.25 ms` *(soak `10.7 s`)* — `PASS` | **`1,097.99 ms`** standalone *(soak max **`2,723.16 ms`**!)* | **`PASS`** |
| **RG-05** Unexpected `5xx` | `0.0%` | `1/61` (`1.64%`, `504`) — `FAIL` | **`0/81` (`0.0%`)** soak + **`0/88` (`0.0%`)** LAT + `0` write `5xx` | **`PASS`** |
| **RG-06** Peak PG search SQL | `<= 1` | `1` — `PASS` | **`1`** (`pg_stat_activity` cross-launch filter) | **`PASS`** |
| **RG-07** Write read-back | `100.0%` | `100.0%` (`39,217/39,217`) — `PASS` | **`100.0%` (`23,411/23,411` `rc2`** · `62,628/62,628` cumulative) | **`PASS`** |

### 3.2 Canonical Inventory (`4.1.0-stage2-rc2` · **`83 PASS · 1 FAIL · 0 NOT_RUN · 0 BLOCKED`**)
- **Automated Unit / Contract / Integration (`TC-FUNC/TAG/STRAT/IDENT/PAGE/AUTH/OPS`):** **`59 / 59 PASS`** (`39/39` live validations, `6/6` anchor lifecycle `409` checks, `7/7` `search_preview` incl. Decision `3f` `8,192 B` / `65,536 B` log cap — *note: contract/validation probes ran under quarantined `ADMIN` account `nick`, separate from `TC-STG-001`!*).
- **Staging Gates (`TC-STG-001..006` — `5 PASS · 1 FAIL`):**
  - `TC-STG-001` **PASS:** `7` disposable real **non-admin `USER`** accounts (`PM`, `MEMBER`, `CUSTOMER`, `OPERATOR` → `path_d_bounded` `18L`, `UNASSIGNED` → `403`, demotion → `409 session_permission_changed`, revocation → `403` w/ scoped eviction; `7/7` deleted). *Quarantined `ADMIN`: `200` on assigned `qi-fte-poc`, `403` on unassigned `superadmin_personal` (`ADMIN_SEE_ALL_PROJECTS=false`).*
  - `TC-STG-002` **PASS:** `10,854 / 10,854` exact tuples (`13/13` queries across `4` projects, `149` pages, `0` diffs, non-admin `MEMBER` + `OPERATOR` on `qi-fte-poc`).
  - `TC-STG-003` **PASS (`rc2`):** `3` mid-SQL TCP `RST` trials @ `~434 ms` → residual PG runtime `918 / 1,195 / 1,087 ms` vs **`8,000 ms`** heavy `DRAIN_HOLD` (`+6,805 ms` / `6.7×` headroom).
  - **`TC-STG-004` `FAIL` (`rc2`):** `RG-01` `14.47% > 10.0%` (`RG-02/05/06/07` PASS).
  - `TC-STG-005` **PASS (`rc2`):** `88/88` `200 OK`; `RG-03` `195.64 ms`, `RG-04` `1,097.99 ms`, preview `P95` `41.67 ms`.
  - `TC-STG-006` **PASS:** `strategy=Recreate`, `maxSimultaneousReady=1` (`7.84 s` gap), kill switch `17.68 s < 30 s`, `0` sentinel/token/query leaks across `400` BFF log lines.
- **Live Chrome `158` UX Suite (`TC-UX-001..019` — `19 / 19 PASS`):** `0` open UX defects, `33/33` screenshots inspected. **Transparent disclosure:** `3` edge cases used isolated client-side Playwright `page.route()` fault injection to keep staging read-only: **`TC-UX-008`** (slow-query Cancel), **`TC-UX-011`** (row-level error states), and **`TC-UX-019`** (target-mismatch banner & consecutive skip).

---

## 4. `0.6.0-rc1 → 0.6.0-rc2` Remediation Trail

- **QA / Helm Defects (`DEF-QA-S2-001..006`):** **`002`** (P1: heavy `DRAIN_HOLD` `5s→8s`, `grace=30s`, `24s/27s` drain), **`003`** (P2: fail-closed `hasKey` Helm overlay for legacy `bff.search.enabled=false`), and **`004`** (P3: `maxConcurrent=0` exits `1`) **`VERIFIED_FIXED`**. **`001`** (`RG-01` `21.61%→14.47%`) remains **`PARTIALLY_FIXED / OPEN`**. **`005`** (P3: `RollingUpdate` on flag-off) & **`006`** (P3: frozen `0.5.7` strings) remain non-blocking P3.
- **Live Frontend UX Defects (`DEF-S2-001..008` — `8 / 8 VERIFIED_FIXED`):**
  - **`DEF-S2-001` (`P0` — critical live catch!):** Replaced `<form>`/`type="submit"` (`0` left in `prototype/src/project/`) after live staging proved ReportPortal `5.15.6`'s embedded `<iframe sandbox="allow-same-origin allow-scripts allow-popups">` omits `allow-forms`, silently blocking search submissions.
  - **`DEF-S2-002` (`P1`):** Keyed header `Cancel` button stops duplicate search on abort (`1 → 1` reqs).
  - **`DEF-S2-003..005` (`P2`):** `0`-match capped badge (`6.11:1`), unified `OR` chips for `Status`/`Defect`/`lattr` (`9/9` L&D AA/AAA), viewer-local log timestamps w/ ISO UTC `title`.
  - **`DEF-S2-006..008` (`P3`):** Deduped Browse cap ratio + Split `[50/336]`, accurate `429`/uncapped Path D copy, `Expand` short-log `280→88 px` (`UX-POLISH-01` resolved).

---

## 5. Activation, Kill Switch & Rollback Commands *(Do NOT Run Activation Without Approval)*

Full procedure & anchor-filter spec (`qi-all-default-launches`): [**`ANCHOR_FILTER_RUNBOOK.md`**](../stage2/ANCHOR_FILTER_RUNBOOK.md).

```zsh
# Enable ONLY after explicit Checkpoint 2 Option B approval (example: single pilot project 'clearing')
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values \
  --set search.enabled=true --set-string search.allowedProjects="clearing" \
  --set search.maxLaunches=50 --set search.abortDrainHoldHeavyMs=8000

# Emergency kill switch (< 30 s, zero code rebuild — both search.enabled=false & bff.search.enabled=false fail closed)
helm upgrade rp-portfolio deploy/helm/rp-portfolio -n rp-portfolio --reuse-values --set search.enabled=false

# Full Helm rollback to frozen v0.5.7 baseline (Revision 18)
helm rollback rp-portfolio 18 -n rp-portfolio --wait --timeout 120s
```

---

## 6. Remaining Limitations & Unexecuted Items

- **Unexecuted capacity tiers:** `Tier XL` (`1,620L / 129,600`) & `Stress` (`3,000L / 300,000`) **`UNEXECUTED`** (`1 CPU` sandbox limit).
- **Unexecuted a11y/hardware checks:** Live VoiceOver/NVDA verbal review & physical `2×` Retina `Cmd+` DPI scaling.
- **Upstream RP/PG characteristics:** PostgreSQL `18.6` `statement_timeout = 0` (unlimited) and `service-api:5.15.6` emits `0` `PQcancel` on client disconnect (mitigated by `8,000 ms` `DRAIN_HOLD` + optional DBA role-scoped `statement_timeout` `15s–30s` documented in Runbook §4.1).
- **Tight `RG-02` margin under aggressive synthetic load:** Combined `429` was `4.94%` (`0.06 pp` under `5.0%` w/ `12 s` 2nd viewer; primary `4.23%`).
- **`DEF-QA-S2-005` (`P3`):** Reverting to `RollingUpdate` on flag-off caused a brief transient endpoint-swap `504` (also observed live during Rev `27` transition; `<= 1` search pod invariant stayed intact).
- **Pre-existing / cluster hygiene:** `BUG-EXT-01` (`bff/src/rpClient.ts:371`, untouched & bypassed by V3); disposable valid filter `qi-all-default-launches` (`id=48`) remains clean on `qi-fte-poc`; **all `5` active projects untouched** (`0` leftover `soak-*` launches, `0` leftover `qa_v3_*` users, `+0` pod restarts). Production edge proxy access logs (when enabled) MUST strip `?query` strings.

---

## 7. Checkpoint 2 Decision Options for Initiating User

Reply directly in conversation with **one** option (logged verbatim in [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md)):

1. **Option A — `HOLD` *(Recommended strictly per hard `RG-01` gate)***: Keep default-off (`search.enabled=false`, Rev `27`) until `TC-STG-004` empirically passes `≤ 10.0%` on `≥ 2 CPU` staging/prod PostgreSQL (or with tighter `maxLaunches` / request cooldown).
2. **Option B — `CONDITIONAL PILOT` *(1-project pilot, e.g. `clearing`)***: Explicitly accept the residual `14.47%` `1-CPU` saturation risk (measured at `40 searches/min + 224 wr/s`), authorize enabling `search.enabled=true` on **1 named project** (`maxLaunches=50`, `abortDrainHoldHeavyMs=8000`, `maxConcurrent=1`), and authorize version/release metadata bump (`0.6.0`).
3. **Option C — `REJECT / ROLL BACK`**: Execute `helm rollback rp-portfolio 18 -n rp-portfolio --wait` to return staging to frozen `v0.5.7`.

---

## 8. Key Evidence Index

- **QA Staging Report (`2.0.0-stage2-rc2`):** [STAGE2_QA_REPORT.md](../stage2/qa-evidence/STAGE2_QA_REPORT.md) · [staging-results-rc2.json](../stage2/qa-evidence/staging-results-rc2.json) · [staging-results.json](../stage2/qa-evidence/staging-results.json)
- **Live Chrome UX Report (`rc1 → rc2`):** [STAGE2_UX_VERIFICATION_REPORT.md](../ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md)
- **Canonical Test Inventory (`4.1.0-stage2-rc2`, `84` cases):** [TEST_CASE_INVENTORY.md](../qa/TEST_CASE_INVENTORY.md) · [test-cases.json](../qa/test-cases.json)
- **Operational Runbook & Ledger:** [ANCHOR_FILTER_RUNBOOK.md](../stage2/ANCHOR_FILTER_RUNBOOK.md) · [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md)
- **`0.6.0-rc2` Verified Fix Screenshots (`8 / 8`):** [rc2_rp_iframe_search_1280.png](../ux-verification/stage2/screenshots/rc2_rp_iframe_search_1280.png) · [rc2_0match_cap_1440.png](../ux-verification/stage2/screenshots/rc2_0match_cap_1440.png) · [rc2_or_status_defect_1440.png](../ux-verification/stage2/screenshots/rc2_or_status_defect_1440.png) · [rc2_local_log_ts_1440.png](../ux-verification/stage2/screenshots/rc2_local_log_ts_1440.png) · [rc2_expand_shortlog_1440.png](../ux-verification/stage2/screenshots/rc2_expand_shortlog_1440.png) · [rc2_nick_uncapped_1440.png](../ux-verification/stage2/screenshots/rc2_nick_uncapped_1440.png) · [rc2_429_empty_1440.png](../ux-verification/stage2/screenshots/rc2_429_empty_1440.png) · [rc2_split_upper_cap_1440.png](../ux-verification/stage2/screenshots/rc2_split_upper_cap_1440.png)
