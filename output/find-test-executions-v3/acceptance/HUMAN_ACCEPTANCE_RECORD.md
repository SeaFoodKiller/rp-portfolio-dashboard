# Human Acceptance Governance Sign-Off Record — Find Test Executions MVP (V3)

```text
================================================================================
  CHECKPOINT 1 (R3 / V3.2 FINAL):  APPROVED — STAGE 2 AUTHORIZED
                                   (2026-12-06T18:07:45+08:00)
  §4.2 TECHNICAL DECISIONS:        RESOLVED (2026-12-06T18:11:31+08:00)
  CP1 ROUND 1 / ROUND 2:           RECORDED — REVISIONS (09:27 / 16:58 +08:00)
  CHECKPOINT 2 — ROUND 1:          RECORDED — OPTION A: HOLD
                                   (2026-12-07T21:24:59+08:00 · STAGE 2.1 H-01..H-06 AUTHORIZED)
  CHECKPOINT 2 — ROUND 2:          RECORDED — SCOPE FREEZE & FINAL RELEASE PREP
                                   (2026-12-08T19:26:17+08:00 · 0.6.0-rc4 PREPARED)
  OFFICIAL RELEASE (`v0.6.0`):     AUTHORIZED & TAGGED (2026-12-13T22:05:09+08:00)
                                   (Chart 0.3.0 · rp-portfolio:0.6.0 · DEFAULT-OFF)
  CONTROLLED PILOT ACTIVATION:     PENDING — NOT AUTHORIZED (NO ACTIVE PROJECTS ENABLED)
================================================================================
```

> **CRITICAL NON-DELEGABILITY RULE:**  
> Per [REPORTPORTAL_V3_AGENT_HANDOFF.md](../../REPORTPORTAL_V3_AGENT_HANDOFF.md#L7-L8) (and lines 20, 37, 46), **old discovery `CONDITIONAL GO`, automated checks, and Agent reviews do NOT constitute authorization to implement or release. Only an explicit confirmation message from the initiating user in conversation authorizes advancing past each Stop Point.**  
> **Checkpoint 1** (`2026-12-06T18:07:45+08:00`, `2026-12-06T18:11:31+08:00`), **Checkpoint 2 Round 1 (`Option A — HOLD`, `2026-12-07T21:24:59+08:00`)**, **Checkpoint 2 Round 2 (`Scope Freeze & Final Release Preparation`, `2026-12-08T19:26:17+08:00`)**, and **Official `v0.6.0` Release Authorization (`2026-12-13T22:05:09+08:00`)** record explicit conversation messages posted by the initiating user. **Controlled Pilot Activation on active projects (`search.enabled=true` / `search.allowedProjects`) remains PENDING & NOT AUTHORIZED — neither automation nor any Agent may check a Pilot Activation box or enable search on active projects without explicit user authorization.**

---

## 1. Record Metadata & Versioned Evidence Baseline

| Field | Value |
|---|---|
| **Document ID** | `QI-FTE-V3-ACC-REC-002` |
| **Record Version** | **`6.0.0-cp2-r2-pending`** *(Stage 2.1 `0.6.0-rc3` verified `84/84 PASS`, `7/7` gates PASS on `>= 2/2` CPU; CP2 Round 2 PENDING / Pilot NOT AUTHORIZED)* |
| **Prepared / Reconciled By** | Independent Human Acceptance Agent *(records initiating user's explicit messages only — holds zero independent approval authority)* |
| **Updated At** | `2026-12-07` *(CP1: `2026-12-06T18:07:45+08:00` · §4.2: `2026-12-06T18:11:31+08:00` · CP2 R1 HOLD: `2026-12-07T21:24:59+08:00` · **CP2 R2: PENDING**)* |
| **Companion Acceptance Packs** | CP1: [HUMAN_ACCEPTANCE_PACK.md](./HUMAN_ACCEPTANCE_PACK.md) (`3.0.0-v3.3.1`) · CP2 R1: [CHECKPOINT_2_RELEASE_PACKAGE.md](./CHECKPOINT_2_RELEASE_PACKAGE.md) (`1.0.0-stage2-rc2`) · **CP2 R2:** [STAGE21_ACCEPTANCE_ADDENDUM.md](./STAGE21_ACCEPTANCE_ADDENDUM.md) (`1.0.0-stage2.1-rc3`) |
| **Task Charter Reference** | [REPORTPORTAL_V3_AGENT_HANDOFF.md](../../REPORTPORTAL_V3_AGENT_HANDOFF.md) |
| **Git Baseline / Release Freeze** | `v1.1-product-craft` @ `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`v0.5.7` untouched in `CURRENT_RELEASE.md` / `RELEASE_MANIFEST.json` / `Chart.yaml` / `package.json`; tracked diff SHA256 `5feefad77849626f…`, `44/44` hashed inputs in [RC3_TRACEABILITY_MANIFEST.json](../stage2/RC3_TRACEABILITY_MANIFEST.json)) |
| **Staging Candidate (`0.6.0-rc3`)** | **`rp-portfolio:0.6.0-rc3`** (`sha256:d6eb7d4b84229eb0dd4267695dd99cf04733744051b876739acaeda7375dd708`, OCI `sha256:2afdfe9be93e49a7600cd28b95a917387491fbcd54ac28cf8d29802f4dc7b995`, `165,659,061 B`) · **Restored default-off** at **Helm Rev `57`** (`rp-portfolio-6fdc5c59fb-gk2xv`, `0` endpoint-swap `504`s) · Rollback baseline `v0.5.7` intact at **Rev `18`** |
| **Approved Reference Prototype** | `V3.2 Final (V3.3.1)` — [option-hybrid-v33.html](../prototype/option-hybrid-v33.html) + [index.html](../prototype/index.html) *(preserved untouched)* |
| **Backend Contract Version** | `3.0.0-rc2` *(strictly additive `estimated_item_budget_exceeded`)* + [V32_COMPATIBILITY_REVIEW.md](../contract/V32_COMPATIBILITY_REVIEW.md) + [ANCHOR_FILTER_RUNBOOK.md](../stage2/ANCHOR_FILTER_RUNBOOK.md) |
| **Stage 2 / 2.1 UX Verification** | **`PASS` — `19/19` `TC-UX-*` PASS (`rc2`) + `rc3 §11` PASS (`fte-item-budget-banner` AAA `14.16:1`/`12.55:1`, `0` open defects, `36/36` PNGs)** — [STAGE2_UX_VERIFICATION_REPORT.md](../ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md) |
| **Stage 2.1 QA Report & Inventory** | `4.2.0-stage2.1-rc3` (`84` cases: **`84 PASS · 0 FAIL · 0 NOT_RUN · 0 BLOCKED`** · **`7/7` gates PASS on `>= 2/2` CPU** · `DEF-QA-S21-001` P2 edge case & `W3b` `11.11%` disclosed · Rec: **`READY FOR CONTROLLED PILOT — CONDITIONAL ON MANDATORY ENVELOPE`**) — [STAGE21_QA_ADDENDUM.md](../stage2/qa-evidence/STAGE21_QA_ADDENDUM.md) · [TEST_CASE_INVENTORY.md](../qa/TEST_CASE_INVENTORY.md) |
| **Checkpoint 1 Round 3 Status** | **`APPROVED — STAGE 2 AUTHORIZED`** *(`2026-12-06T18:07:45+08:00` · §4.2 resolved `2026-12-06T18:11:31+08:00`)* |
| **Checkpoint 2 Round 1 Status** | **`OPTION A — HOLD`** *(`2026-12-07T21:24:59+08:00` · Stage 2.1 `H-01..H-06` authorized; Pilot/Prod **NOT AUTHORIZED**)* |
| **Checkpoint 2 Round 2 Status** | **`PENDING — AWAITING INITIATING USER CONFIRMATION (PILOT / PRODUCTION ROLLOUT NOT AUTHORIZED)`** |

---

## 2. Recorded Historical Decisions (Checkpoint 1 R1–R2 & Checkpoint 2 R1)

*(Prior conversation decisions by the initiating user; neither granted Pilot / Production Rollout authorization.)*

| Gate / Round | Timestamp | Outcome | Release / Next Gate Authorized? | Decision Summary |
|---|---|---|---|---|
| **CP1 · Round 1** *(V3.1 Opt A/B/C)* | **`2026-12-06T09:27:06+08:00`** | **`Request revisions — proceed with final V3.2 design integration`** | Stage 2: **NO** | Rejected Option A's persistent left split rail; selected **Option C's search & filtering** combined with **Option B's execution detail & investigation**. Delivered as `V3.2.1` (`option-hybrid-final.html`), keeping V3.1 untouched. |
| **CP1 · Round 2** *(V3.2.1 Hybrid)* | **`2026-12-06T16:58:27+08:00`** | **`V3.2 direction accepted — focused final refinements FINAL-01..08 requested before resubmitting Checkpoint 1`** | Stage 2: **NO** | Confirmed integrated V3.2 direction; requested focused final refinements **`FINAL-01..08`**. Delivered as `V3.2 Final / V3.3.1` (`option-hybrid-v33.html`), keeping V3.2.1 untouched. |
| **CP2 · Round 1** *(`0.6.0-rc2`)* | **`2026-12-07T21:24:59+08:00`** | **`Option A — HOLD` *(proceed w/ Stage 2.1 `H-01..H-06`)*** | Pilot / Prod: **NO** *(Stage 2.1: **YES**)* | Held release strictly on mandatory blocker **`RG-01` (`14.47% > 10.0%`)**. Preserved `rp-portfolio:0.6.0-rc2` in isolated staging disabled by default (Rev `27`). Authorized focused **Stage 2.1 Performance & Operational Hardening (`H-01..H-06`)**, stopping again at **Checkpoint 2 Round 2**. |

---

## 3. Round 3 Pre-Walkthrough Readiness Checklist

### 3A. Completed Stage 1 Round 3 Automated / Independent Inputs
*(Verified tool/agent inputs ONLY — none of these granted approval on their own.)*

- [x] **V3.2 Final (`V3.3.1`) prototype & refinement notes delivered** — [option-hybrid-v33.html](../prototype/option-hybrid-v33.html) (`FINAL-01..08`), updated [index.html](../prototype/index.html), [V32_FINAL_REFINEMENT_NOTES.md](../design/V32_FINAL_REFINEMENT_NOTES.md); `0` external URLs; `357/357/357` i18n parity (`en-GB`, `zh-CN`, `zh-TW`/`zh-HK`); all `7` baselines preserved untouched (`AUD-45`).
- [x] **Backend contract `3.0.0-rc2` confirmed 100% unchanged** — `0` new APIs or schema changes; `6/6 CON-*` fixed (`20/20` JSON valid); Stage 2 notes `DEV-V32-02..07` preserved ([V32_COMPATIBILITY_REVIEW.md](../contract/V32_COMPATIBILITY_REVIEW.md)).
- [x] **Independent V3.3.1 UX browser audit passed (`0` open defects)** — Chrome `158.0.8127.108` (`716` reqs, `0` console/page/HTTP/external errs): `28/28` viewports `0 px` ovf, `7/7` adaptive detail modes, `28/28` popovers, `8/8` `FINAL-01..08` PASS, `5/5` core regressions, `12/12` locale×theme×density, `25/25` Light & `25/25` Dark WCAG AA (`REQUESTED` `2.21:1 → 7.89:1` AAA!), `27/27` Hub links `200`, `4/4` untouched baselines PASS, `6/6` `DEF-V33-001..006` + QA-Low-1/2 fixed, `19/19` PNGs ([UX_VERIFICATION_V33.md](../ux-verification/UX_VERIFICATION_V33.md)).
- [x] **Independent QA static audit & inventory synced (`3.3.0-rc1`)** — `41/49` `AUD-*` PASS (`0` errs; `5/5` V3.3.1 checks `AUD-45..49` PASS; `8` unchanged Stage 2/mock quirks); `84` canonical cases (`prototype_ux_v33_status: 19/19 PASS`, `v32: 16/16`, `v31: 11/11`) ([CONTRACT_COVERAGE_REVIEW.md §9](../qa/CONTRACT_COVERAGE_REVIEW.md#L219-L236)).
- [x] **Transparent disclosures compiled** — `index.html:771` label note, `3` raw `metrics-v33.json` helper booleans explained in `UX_VERIFICATION_V33.md §4`, `DEV-V32-02..07`, mock vs discovery `ADMIN` POC vs staging gates, baseline notes ([HUMAN_ACCEPTANCE_PACK.md §4](./HUMAN_ACCEPTANCE_PACK.md#4-independent-evidence-summary--transparent-disclosures)).

### 3B. Initiating User Round 3 Review Confirmation *(Completed)*
- [x] Initiating user reviewed **`option-hybrid-v33.html` (V3.2 Final)**, approved Checkpoint 1 with non-blocking P2 finding **`UX-POLISH-01`**, and explicitly authorized Stage 2 (`2026-12-06T18:07:45+08:00`).
- [x] Initiating user explicitly resolved all **8** outstanding §4.2 technical decisions (`2`, `3a–3g`) prior to implementing affected components (`2026-12-06T18:11:31+08:00`).

### 3C. Stage 2 Execution & Stop Point 2 Gate Posture
- `COMPLETED (DEFAULT-OFF)` — Stage 2 production implementation (`rp-portfolio:0.6.0-rc2`, Helm **Rev `27`** restored to `search.enabled=false`, `search.allowedProjects=""`)
- `COMPLETED` — `bff/` (`74/74`) & `prototype/` (`178/178`) Vitest, `typecheck`, `build` + live React SPA Chrome `158` walkthrough (`19/19` `TC-UX-*` PASS, `8/8` `DEF-S2-001..008` fixed)
- `COMPLETED (83 PASS · 1 FAIL)` — Independent staging verification on `rp-2607` (`6/7` release gates PASS; **`TC-STG-004` / `RG-01` FAIL: `14.47% > 10.0%`** on `1 CPU` saturation)
- `COMPLETED (84/84 PASS on >= 2/2 CPU)` — **Stage 2.1 Performance & Operational Hardening (`H-01..H-06`, `rp-portfolio:0.6.0-rc3`)** verified independently (`7/7` release gates PASS on `>= 2/2` CPU; `DEF-QA-S21-001` P2 & `W3b` `11.11%` disclosed; restored default-off at **Helm Rev `57`**)
- **`PENDING / NOT AUTHORIZED`** — Controlled Pilot / Production Rollout (awaiting explicit **Checkpoint 2 Round 2** initiating-user confirmation)

---

## 4. CHECKPOINT 1 (ROUND 3 — V3.2 FINAL) — Formal Human Decision Ledger (`APPROVED`)

### 4.1 Overall Round 3 Outcome *(`2026-12-06T18:07:45+08:00`)*
- [x] **Approve V3.2 Final (`option-hybrid-v33.html`) & Authorize Stage 2** — **`Decision: APPROVED — Proceed to Stage 2`** *(Unlocks production BFF + React SPA + Helm implementation & isolated staging verification; pauses again at Stop Point 2 before opening any pilot. Production / Pilot Release: **NOT AUTHORIZED**.)*
- [ ] **Request further revisions**
- [ ] **Reject / Defer (Stop)**

**Logged Non-Blocking UX Finding — `UX-POLISH-01` (`P2 — Non-blocking · Inspector spatial composition`):**
> *"The execution detail area still feels slightly wider than necessary in some scenarios, particularly when displaying relatively small amounts of execution evidence."*  
> **Disposition:** Delegated to **Designer Agent** for refinement during production integration and real-data evaluation *(resolved & verified in live Stage 2 `0.6.0-rc2`: `compact` `800 px` / `rich` `980 px` inner measure, `42 px` zero-log placeholder, `Expand` short-log `280→88 px`)*.

### 4.2 Design & Stage 2 Contract Decisions — **Resolved `2026-12-06T18:11:31+08:00`**

*(All original decision IDs `2`, `3a–3g` preserved verbatim.)*

| # | Decision Topic | Recommended Default | Recorded Initiating User Disposition | Binding Stage 2 Constraint / Notes |
|---:|---|---|---|---|
| **2** | **`1280×720` Split threshold** *(Adaptive Split View Threshold)* | Keep `SPLIT_MIN_WIDTH = 1160 px` (`407\|826`, `4+1` unclipped cards) | **`[DELEGATED TO DESIGNER AGENT]`** | Determine adaptive presentation from actual container dimensions, execution-list readability, evidence readability, visual balance, and realistic user workflows. No rigid viewport threshold prescribed. `UX-POLISH-01` remains non-blocking P2. *(Implemented w/ `1140 / 1100 px` `40 px` hysteresis.)* |
| **3a** | **Repeated same-key `iattr`** | Reject w/ `400 item_same_key_unsupported` | **`[x] Accept recommended default`** | Reject repeated distinct same-key `iattr` clauses with HTTP **`400 item_same_key_unsupported`**. |
| **3b** | **Cross-request search cache** | Omit in MVP | **`[x] Accept recommended default`** | Omit cross-request search result cache in MVP. Still preserve current bounded search session, loaded result pages, pagination state, selected execution, and return-to-results context + strict authz isolation/revocation. |
| **3c** | **Helm rollout strategy (`c=1`)** *(Deployment Concurrency & Helm Rollout)* | `strategy.type: Recreate` (`~5–15 s` gap, `replicaCount <= 1` guard) | **`[x] Accept recommended default`** *(subject to mandatory staging verification)* | Global expensive-search concurrency **`= 1`**, Helm **`strategy.type: Recreate`**, enforce single-replica guard. Validate safe query draining, restart, cancellation, timeout, and permit release in staging (**do not assume HTTP abort terminates DB query**; MVP constraint, not permanent architecture). |
| **3d** | **Undeclared restart caveat** *(Observed-only Restart Caveat)* | Accept read-only caveat + declare `searchAnchorFilters.<p>.expected: true` | **`[x] Accept recommended default`** | Preserve read-only restart caveat; declare expected Anchor Filters via deployment config & operational runbook; never silently broaden scope; use bounded fallback or fail-closed contract. |
| **3e** | **TOCTOU anchor post-check** | `SEARCH_ANCHOR_POSTCHECK=true` (`+15–20 ms`; ABA unprovable) | **`[x] Accept recommended default`** | Enable **`SEARCH_ANCHOR_POSTCHECK=true`**; preserve documented residual ABA modify-and-revert limitation; validate modify/delete/mismatch during independent testing. |
| **3f** | **`DEV-V32-02` log truncation** *(Log Preview Defaults)* | Optional `logsTruncated`/`logsTotalCount`/`logsLimitApplied` + `8 KiB` cap | **`[x] Accept existing verified bounded log-preview defaults`** | See exact verified contractual defaults box immediately below (conservative entry/total caps added where baseline `service.ts:937` lacked a cap; verified live in Stage 2). On-demand only; **zero prefetching**. |
| **3g** | **`DIV-09` sibling scope** *(Duplicate Sibling Scope)* | Page-local `fte-page-siblings` (*"On this page only"*), `ambiguousLaunchRecords: []` | **`[x] Accept recommended default`** | No implicit full-launch sibling scan in `mode=search_preview`. Preserve same-page duplicate indicators & exact physical navigation. Empty `ambiguousLaunchRecords` **MUST NOT** be treated as proof of no duplicates; clearly disclose unverified full-launch scope. **No additional full-scan button in MVP.** |

#### Exact Verified Contractual Defaults Recorded for Decision `3f` (Log Preview)
- **Endpoint:** `GET /v1/{project}/log?filter.eq.item={itemId}` ([bff/src/rpClient.ts](../../../bff/src/rpClient.ts), [bff/src/project/service.ts](../../../bff/src/project/service.ts), [BACKEND_CONTRACT_V3.md:468-469](../contract/BACKEND_CONTRACT_V3.md#L468-L469))
- **Default page size:** **`20`** entries (wrapper hard ceiling **`50`**) · **Upstream sort:** **`logTime,DESC`** · **`logsStatus`:** `'loaded' | 'empty' | 'unavailable'`
- **Conservative bounded response-size caps:** **`8,192` chars (`8 KiB`) per log entry**, **`65,536` chars (`64 KiB`) total log payload** per preview response *(verified live on staging: `8` of `24` entries, `maxEntryChars=8,192`, `totalLogChars=65,536`)*
- **Additive non-breaking truncation metadata:** `logsLimitApplied`, `logsTotalCount`, `logsTruncated`, `logsOrder: 'desc'`, entry `truncated?: boolean` · **On-demand only; zero batch prefetching**

#### Delegated Engineering & Design Authority *(`2026-12-06T18:11:31+08:00`)*
Routine implementation and visual-craft decisions resolved within approved boundaries; escalate only material scope, correctness, security, safety, decision-integrity (DI), performance, or deployment impacts.

### 4.3 Round 3 Sign-Off Attestation Fields

| Governance Field | Recorded Value |
|---|---|
| **Checkpoint 1 Round 3 Status** | **`APPROVED — Proceed to Stage 2`** *(§4.2 Resolved · Pilot/Production NOT AUTHORIZED)* |
| **Approved Reference Prototype** | [`prototype/option-hybrid-v33.html`](../prototype/option-hybrid-v33.html) (`V3.2 Final / V3.3.1`) |
| **Confirmed By (Initiating User)** | Initiating user *(explicit conversation confirmations)* |
| **Confirmation Timestamps (ISO-8601 w/ TZ)** | **CP1 Approval:** `2026-12-06T18:07:45+08:00` · **§4.2 Resolution:** `2026-12-06T18:11:31+08:00` |
| **Conversation / Message Reference** | Initiating user messages at `2026-12-06T18:07:45+08:00` (CP1 Final Human Acceptance) & `2026-12-06T18:11:31+08:00` (§4.2 Technical Decisions Resolution), relayed by Lead/Orchestrator (`fa44b027-db25-4b58-a605-1d10b5aaeb4a`) |
| **Verbatim User Confirmation Excerpt** | `"Decision: APPROVED — Proceed to Stage 2 ... Checkpoint 1: APPROVED / Stage 2: AUTHORIZED / Production / Pilot Release: NOT AUTHORIZED"` |
| **Conditions / Non-Blocking Findings / Constraints** | 1. **`UX-POLISH-01` (P2, non-blocking)** delegated to Designer Agent.<br>2. **§4.2 resolved** (`2`, `3a–3g`) before implementing affected components.<br>3. Mandatory staging verification (`3c`, `3e`, `3f`).<br>4. Production feature activation **disabled by default** (`ENABLE_CROSS_LAUNCH_SEARCH=false`, `SEARCH_ALLOWED_PROJECTS=""`). |
| **Ledger Updated By (Agent)** | Independent Human Acceptance Agent *(recording user's explicit decisions on `2026-12-06`)* |

---

## 5. STOP POINT 2 — Controlled Pilot / Production Rollout Ledger (`R1: HOLD · R2: PENDING`)

```text
================================================================================
  CHECKPOINT 2 — ROUND 1:   RECORDED — OPTION A: HOLD (2026-12-07T21:24:59+08:00)
                            STAGE 2.1 AUTHORIZED (H-01..H-06)
  CHECKPOINT 2 — ROUND 2:   PENDING — AWAITING INITIATING USER CONFIRMATION
                            (STAGE 2.1 0.6.0-rc3 VERIFIED · PILOT NOT AUTHORIZED)
  STAGING POSTURE:          rp-portfolio:0.6.0-rc3 RESTORED DEFAULT-OFF (Helm Rev 57)
================================================================================
```

### 5.1 Stage 2 Automated / Independent Verification Results (`rp-portfolio:0.6.0-rc2` — **6 / 7 Checked, `TC-STG-004` FAILED**)
*(Verified inputs ONLY — **do NOT authorize pilot release!** `TC-STG-004` remains unchecked pending independent Stage 2.1 verification. Full evidence in [CHECKPOINT_2_RELEASE_PACKAGE.md](./CHECKPOINT_2_RELEASE_PACKAGE.md).)*

- [x] **`bff/` & `prototype/` Vitest, `typecheck`, `build` + live SPA Playwright (`PASS` — `rc2`):** `bff/` `74/74` (`631.6 kb`), `prototype/` `178/178` (`ExecutionSearchModal` lazy `30.02 kB` gzip JS + `9.13 kB` gzip CSS); live Chrome `158` **`19/19` `TC-UX-*` PASS** (incl. real embedded RP `5.15.6` sandboxed iframe, `8/8` `DEF-S2-001..008` fixed, `UX-POLISH-01` resolved, `44/44` L & `43/43` D WCAG AA; `3` `page.route()` fault-injected UI cases `TC-UX-008/011/019` disclosed).
- [x] **`TC-STG-001` — Real non-admin RBAC (`PASS`):** `7/7` disposable `USER` roles (`PROJECT_MANAGER`, `MEMBER`, `CUSTOMER`, `OPERATOR` → `path_d_bounded` `18L`, `UNASSIGNED` → `403`, demotion `409`, revocation `403` w/ scoped eviction; `ADMIN` quarantined separately; `7/7` accounts deleted).
- [x] **`TC-STG-002` — Production-shaped page-by-page tuple reconciliation (`PASS`):** `10,854 / 10,854` exact tuples (`13/13` queries across `4` projects, `149` pages, `0` missing/extra/dup/inversions; `STOPPED`/`CANCELLED`, `status_enum` & `3f` `8,192 B` / `65,536 B` log bounds verified).
- [x] **`TC-STG-003` — PostgreSQL `18.6` `statement_timeout` & disconnect cancel (`PASS` — `rc2`):** `statement_timeout = 0` & `0` `PQcancel` upstream; residual PG SQL `918–1,195 ms` at `50L` vs **`8,000 ms`** heavy `DRAIN_HOLD` (`+6,805 ms` / `6.7×` headroom; `grace=30s`, `24s/27s` drain).
- [ ] **`TC-STG-004` — Repeated `≥ 60 s` `A-B-A-B` CI ingestion soak (`FAIL` — `RG-01: 14.47% > 10.0%`):** *Left unchecked because hard gate **`RG-01`** failed (`14.47%` vs `<= 10.0%`, `CV = 1.19%`, improved from `21.61%` on `rc1` `200L`) under `100%`-saturated `224 wr/s` writes + `~40 searches/min` on `1 CPU` API/PG. Companion sub-gates PASSED: **`RG-02`** `4.23%` prim / `4.94%` comb (`< 5.0%`) & **`RG-07`** `100.0%` read-back (`23,411/23,411` `rc2` + `39,217/39,217` `rc1`). Remains unchecked until independent Stage 2.1 re-verification completes.*
- [x] **`TC-STG-005` — Latency gates (`PASS` — `rc2`):** **`RG-03`** Tier L `P95 = 195.64 ms ≤ 3,000 ms`, **`RG-04`** complex `P95 = 1,097.99 ms ≤ 8,000 ms` (soak max `2,723.16 ms`), **`RG-05`** `0.0%` unexpected `5xx` (`0/81` soak + `0/88` LAT).
- [x] **`TC-STG-006` — Live Kubernetes `Recreate` rollout, kill switch & redaction (`PASS`):** `maxSimultaneousReady = 1` (`7.84 s` gap), Helm multi-replica / `maxConcurrent=0` / legacy `bff.search.enabled=false` guards fixed (`DEF-QA-S2-003/004`), kill switch `17.68 s < 30 s` (Rev `27` default-off verified), `0` log leaks across `400` lines; proxy `?query` scrubbing documented.

### 5.2 Recorded Decision — Checkpoint 2 Round 1 (`2026-12-07T21:24:59+08:00` · `Option A — HOLD`)

- [x] **Option A — `HOLD`** *(Proceed with focused **Stage 2.1 — Performance & Operational Hardening: `H-01..H-06`**; `rp-portfolio:0.6.0-rc2` preserved default-off at Helm Rev `27`)*
- [ ] **Option B — Approve Conditional Controlled Pilot**
- [ ] **Option C — Reject & Roll Back**

| Governance Field | Recorded Value |
|---|---|
| **Checkpoint 2 Round 1 Outcome** | **`Option A — HOLD`** *(Proceed with focused Stage 2.1: `H-01..H-06`)* |
| **Controlled Pilot / Production Rollout** | **NOT AUTHORIZED** *(Must stop again at **Checkpoint 2 Round 2**!)* |
| **Authorization Granted** | **Stage 2.1 remediation & isolated staging verification AUTHORIZED:**<br>• **`H-01`:** Resource sensitivity<br>• **`H-02`:** Search coverage (`50` / `100` / `200`) + shared launch model<br>• **`H-03`:** Dense `1,440–2,000`-case launches<br>• **`H-04`:** Cancellation + deployment safety + `RollingUpdate` `504` (`DEF-QA-S2-005`)<br>• **`H-05`:** Workload & statistical confidence<br>• **`H-06`:** Traceable release candidate |
| **Staging Baseline Preserved** | `rp-portfolio:0.6.0-rc2` in isolated staging with feature **disabled by default** (`Helm Rev 27`, `search.enabled=false`, `search.allowedProjects=""`) |
| **Confirmed By (Initiating User)** | Initiating user *(explicit conversation confirmation)* |
| **Confirmation Timestamp (ISO-8601 w/ TZ)** | **`2026-12-07T21:24:59+08:00`** |
| **Conversation / Message Reference** | Initiating user CP2 Round 1 decision at `2026-12-07T21:24:59+08:00`, relayed by Lead/Orchestrator (`fa44b027-db25-4b58-a605-1d10b5aaeb4a`) |
| **Verbatim User Confirmation Excerpt** | `"Decision: Option A — HOLD ... RG-01 remains a mandatory release blocker. The observed ingestion throughput degradation of 14.47% exceeds the approved 10% threshold. Controlled pilot activation and production rollout are not authorized. Preserve rp-portfolio:0.6.0-rc2 in isolated staging with the feature disabled by default."` |
| **Ledger Updated By (Agent)** | Independent Human Acceptance Agent *(recording user's explicit decision on `2026-12-07`)* |

### 5.3 Checkpoint 2 Round 2 Human Sign-Off Ledger (`PENDING — AWAITING INITIATING USER CONFIRMATION`)

#### 5.3A Completed Stage 2.1 Automated / Independent Verification Inputs (`0.6.0-rc3` — `84/84 PASS`, `7/7` Gates PASS on `>= 2/2` CPU)
*(Verified tool/agent inputs ONLY — **do NOT authorize pilot release!** Full evidence in [STAGE21_ACCEPTANCE_ADDENDUM.md](./STAGE21_ACCEPTANCE_ADDENDUM.md) & [STAGE21_QA_ADDENDUM.md](../stage2/qa-evidence/STAGE21_QA_ADDENDUM.md).)*

- [x] **`H-01` — Resource sensitivity evidence verified independently:** Root cause proven (`~92×` jOOQ 3-way join × 2 + `work_mem=4 MB` `67.6–305.3 MB` temp spill + dual `1/1` CPU throttling); mandatory **`>= 2 CPU` API + `>= 2 CPU` PG** envelope established (`0.0%` API / `<= 0.6%` PG throttling; `(1,1)` CPU explicitly marked unsupported).
- [x] **`H-02` — Search coverage (`50` / `100` / `200`) + shared launch model verified:** `maxLaunches=50` + `maxEstimatedItems=8000` leaves `50×80` untrimmed while capping dense shared runs; `100L` borderline opt-in; `200L` fails (`10.2–12.2%`) even at `2/3` CPU due to `~504 MB/arm` temp-sort disk I/O.
- [x] **`H-03` — Dense `1,440–2,000`-case launches verified:** `qi-fte-dense-poc` (`10×1,600`) auto-trimmed `10L → 5L = 8,000` (`800/800` & `400/400` exact tuples, `RG-01` `8.80%`, `RG-04` `3,052 ms`, soak max `3,741 ms`, UX `fte-item-budget-banner` AAA `14.16:1`/`12.55:1`, `3/3` `rc3_*.png`); read-only `qi-ui-stress-validation` (`4×2,000`) `1,623/1,623` exact. *Non-blocking `P2` edge case `DEF-QA-S21-001` (`0`-survivor dense refill `504` at `12,023 ms`) disclosed.*
- [x] **`H-04` — Cancellation + deployment safety + `RollingUpdate` `504` verified:** Single + rapid `3×` mid-SQL TCP `RST` residuals (`723–894 ms` `50L`, `1,886–2,249 ms` `5L=8k` vs `8,000 ms` hold, `peakPg=1`; upstream `statement_timeout=0` & `0` `PQcancel` distinguished); `DEF-QA-S2-005` fixed via `preStop: sleep 5`, `grace=40s`, `Connection: close` (`true→false` `8.68 s`, **`0` `503`/`504`/socket errs** across `311` continuous probes; `false→true` & `true→true` `maxReady=1`).
- [x] **`H-05` — Workload & statistical confidence (`84/84` PASS, `7/7` gates PASS on `>= 2/2` CPU):** `W1` (`6×62s`, `6.38%`), `W2` (`45 l/s`, `0.45%`), `W3a` (`0.0%` `429`), `W3b` (`3` viewers `11.11%` Erlang-B `c=1, queueMax=0` boundary disclosed), `W3c` (`3×5` bursts `3/3` PASS), `Dense` (`8.80%`), `RG-07` `91,333/91,333` (`100.0%`, `153,961` cumulative).
- [x] **`H-06` — Traceable release candidate built & restored default-off:** `rp-portfolio:0.6.0-rc3` (`sha256:d6eb7d4b…`, OCI `sha256:2afdfe9b…`, `165,659,061 B`), `44/44` hashed build inputs verified in [RC3_TRACEABILITY_MANIFEST.json](../stage2/RC3_TRACEABILITY_MANIFEST.json), staging restored **default-off** at **Helm Rev `57`** (`rp-portfolio-6fdc5c59fb-gk2xv`, `404 search_feature_disabled`, `0` `504`s; rollback Rev `18` `v0.5.7` intact; `qi-fte-dense-poc` deleted `404`).

#### 5.3B Recorded Decision — Checkpoint 2 Round 2 (`2026-12-08T19:26:17+08:00` · `Scope Freeze & Final Release Preparation`)

- [x] **Proceed to Final Release Preparation (`0.6.0-rc4`)** *(Accept Stage 2.1 within frozen `>= 2/2` CPU operating envelope; freeze scope; defer 100L/200L/item-budget/concurrency/distributed/OpenSearch/Tier XL expansion; resolve `DEF-QA-S21-001`; consolidate docs; reconcile release candidate metadata & frozen commit; run targeted independent regression; **STOP** before enabling active projects or publishing official `v0.6.0` tag)*
- [ ] **Option A — `HOLD`**
- [ ] **Option C — Reject & Roll Back**

| Governance Field | Recorded Value |
|---|---|
| **Checkpoint 2 Round 2 Outcome** | **`Scope Freeze & Final Release Preparation Authorized`** *(Stage 2.1 accepted within frozen operating envelope; further performance expansion deferred)* |
| **Official `v0.6.0` Tag / Active Project Pilot** | **NOT AUTHORIZED** *(Must stop at **§5.4 Final Release & Pilot Activation Sign-Off**!)* |
| **Accepted Operating Envelope & Scope** | `>= 2 CPU / 2 GiB` API · `>= 2 CPU / 1 GiB` PG (`2 GiB` rec) · `250m / 256 MiB` single-replica BFF · `c=1` · `50L` · `8,000` estimated items (w/ single-launch exception) · Path D `18L` · `8,000 ms` drain hold · `40 s` grace · default-off · explicit allowlist · **low-concurrency interactive operation accepted; general multi-user `RG-02` (`W3b` `11.11%`) deferred** |
| **Confirmed By (Initiating User)** | Initiating user *(explicit conversation confirmation)* |
| **Confirmation Timestamp (ISO-8601 w/ TZ)** | **`2026-12-08T19:26:17+08:00`** |
| **Conversation / Message Reference** | Initiating user CP2 Round 2 directive at `2026-12-08T19:26:17+08:00` (`fa44b027-db25-4b58-a605-1d10b5aaeb4a`) |
| **Verbatim User Confirmation Excerpt** | `"Decision: Proceed to Final Release Preparation. ... Stage 2.1: Accepted within the documented operating envelope. Scope: Frozen. Final Release Preparation: Authorized. Further Performance Expansion: Deferred. ... Stop for final release and pilot activation authorization. Do not automatically enable the feature on active projects or publish the official release tag without explicit authorization."` |
| **Ledger Updated By (Agent)** | Orchestrator / Release Coordinator *(recording user's explicit decision on `2026-12-08`)* |

---

### 5.4 Official Release (`v0.6.0`) Recorded & Controlled Pilot Activation (`PENDING`)

#### 5.4A Completed Final Release Preparation & Independent `0.6.0-rc4` Verification Inputs
*(Verified tool/agent inputs ONLY — do NOT authorize pilot activation!)*

- [x] **`DEF-QA-S21-001` & `DEF-QA-S2-006` resolved and independently verified on `rp-portfolio:0.6.0-rc4`:** Frozen commit `808b1e85d7fb2155b16bb751587dc47d54a1209b` (`0`-byte code diff under `bff/`, `prototype/`, `deploy/`); live dense `5L=8k` `0`-survivor `iattr` returned `HTTP 200` (`10,605 ms < 12 s`, `partial_coverage`, `deadline_exceeded`, `postChecked=true`, valid `nextCursor`, `0` `DRAIN_HOLD`; continuation `HTTP 200`); single-launch `> budget` exception verified live (`1/5` launch, `1,600` items, `4` trimmed); `84/84` QA inventory PASS (`4.3.0-rc4`), `0` open defects (`bff` `82/82`, `prototype` `179/179`, Python `15/15`, Helm `3/3` + `4/4` guards).
- [x] **Consolidated docs, release metadata & default-off staging verified on promoted `0.6.0`:** Updated [CURRENT_RELEASE.md](../../../CURRENT_RELEASE.md), [RELEASE_MANIFEST.json](../../../RELEASE_MANIFEST.json), [README.md](../../../README.md), [PORTFOLIO_DASHBOARD_MANUAL.md](../../../docs/PORTFOLIO_DASHBOARD_MANUAL.md), [ANCHOR_FILTER_RUNBOOK.md](../stage2/ANCHOR_FILTER_RUNBOOK.md), and [RC4_TRACEABILITY_MANIFEST.json](../stage2/RC4_TRACEABILITY_MANIFEST.json); promoted `0.6.0-rc4 → 0.6.0` / Chart `0.3.0` (`rp-portfolio:0.6.0` `sha256:d1b33d11...`, byte-identical UI bundles) deployed **default-off** at **Helm Rev `64`** (`rp-portfolio-68476958d5-59xmc`, `searchEnabled: false`, `searchAllowedProjectsCount: 0`, manifest `"0.6.0"` exact match, `0` log leaks).

#### 5.4B Recorded Decision — Official `v0.6.0` Release (`2026-12-13T22:05:09+08:00`) · Pilot Activation Still `PENDING`

- [x] **Authorize Official `v0.6.0` Release Tag & Metadata Promotion** *(Promote `0.6.0-rc4 → 0.6.0` / Chart `0.3.0`, create local annotated tag `v0.6.0`, keep default-off)*
- [ ] **Authorize Controlled Pilot Activation** *(NOT AUTHORIZED — awaiting explicit project allowlist slug(s) from initiating user)*
- [ ] **Hold at `0.6.0-rc4` Default-Off / Roll Back to `v0.5.7`**

| Governance Field | Recorded Value |
|---|---|
| **Official `v0.6.0` Release Status** | **`AUTHORIZED, TAGGED & PUSHED TO ORIGIN (ANNOTATED TAG v0.6.0, DEFAULT-OFF)`** |
| **Controlled Pilot Activation Status** | **`PENDING — NOT AUTHORIZED (search.enabled=false, search.allowedProjects="")`** |
| **Promoted Release Image (`0.6.0`)** | `rp-portfolio:0.6.0` (`sha256:d1b33d114bc153297a7c340d6759ce6f95f68facef3a130423bead8d41c394c0`, OCI `sha256:970f6cb1…`, Helm Rev `64` default-off; promoted from `0.6.0-rc4` @ `808b1e85`) |
| **Approved Pilot Project Slug(s) (`SEARCH_ALLOWED_PROJECTS`)** | *(blank — not authorized)* |
| **Git Push to Remote `origin` Authorized?** | **`YES`** (`2026-12-13T22:16:52+08:00` — `"push the  0.6 release to origin with documents"`) |
| **Confirmed By (Initiating User)** | Initiating user *(explicit conversation confirmation)* |
| **Confirmation Timestamp (ISO-8601 w/ TZ)** | **`2026-12-13T22:05:09+08:00`** *(release)* · **`2026-12-13T22:16:52+08:00`** *(push to `origin` w/ docs)* |
| **Verbatim User Confirmation Excerpt** | `"authorize  Official v0.6.0 Release"` · `"push the  0.6 release to origin with documents"` |
| **Ledger Updated By (Agent)** | Orchestrator / Release Coordinator *(recording user's explicit decision on `2026-12-13`)* |

---

## 6. Audit & Revision History

| Version | Date | Actor | Status Transition | Summary |
|---|---|---|---|---|
| `1.0.0-pending` | `2026-12-05` | Independent Human Acceptance Agent | `INIT → PENDING (R1)` | Initial Stop Point 1 ledger for V3.1 Options A / B / C. |
| `1.1.0-round1` | `2026-12-06` | Initiating User *(recorded R2)* | `PENDING (R1) → REVISIONS_REQUESTED` | At `2026-12-06T09:27:06+08:00`, requested V3.2 design integration (Option C search/filter + Option B investigation; Option A rejected). Stage 2 NOT authorized. |
| `2.0.0-pending` | `2026-12-06` | Independent Human Acceptance Agent | `PENDING (R2 — V3.2.1)` | Updated ledger for V3.2.1 (`option-hybrid-final.html`). |
| `2.1.0-round2` | `2026-12-06` | Initiating User *(recorded R3)* | `PENDING (R2) → REVISIONS_REQUESTED` | At `2026-12-06T16:58:27+08:00`, accepted V3.2 direction and requested focused final refinements `FINAL-01..08` before resubmitting Checkpoint 1. Stage 2 NOT authorized. |
| `3.0.0-pending` | `2026-12-06` | Independent Human Acceptance Agent | `PENDING (R3 — V3.2 Final)` | Updated ledger for independently verified V3.2 Final / V3.3.1 (`option-hybrid-v33.html`, `0` open prototype defects). |
| `4.0.0-cp1-approved` | `2026-12-06` | Initiating User *(recorded by Human Acceptance Agent)* | `PENDING (R3) → CP1 APPROVED / SP2 OPEN` | Recorded Checkpoint 1 approval (`2026-12-06T18:07:45+08:00`, `UX-POLISH-01`) & §4.2 resolution (`2026-12-06T18:11:31+08:00`, decisions `2`, `3a–3g`). Opened Stop Point 2 (`NOT AUTHORIZED`). |
| `5.0.0-cp2-pending` | `2026-12-06` | Independent Human Acceptance Agent | `SP2 OPEN → SP2 PENDING (R1)` | Paired with [CHECKPOINT_2_RELEASE_PACKAGE.md](./CHECKPOINT_2_RELEASE_PACKAGE.md) (`1.0.0-stage2-rc2`) after `0.6.0-rc2` staging check & default-off restore (Rev `27`). `6/7` passed checked in `§5.1`; `TC-STG-004` unchecked (`RG-01` `14.47% > 10.0%`). |
| `5.1.0-cp2-hold` | `2026-12-07` | Initiating User *(recorded by Human Acceptance Agent)* | `CP2 R1 → HOLD / STAGE 2.1 AUTHORIZED (CP2 R2 PENDING)` | Recorded CP2 Round 1 decision (`2026-12-07T21:24:59+08:00`): `Option A — HOLD`; authorized Stage 2.1 (`H-01..H-06`); Pilot/Prod NOT AUTHORIZED. |
| `6.0.0-cp2-r2-pending` | `2026-12-07` | Independent Human Acceptance Agent | `CP2 R2 → PENDING (READY FOR CONTROLLED PILOT — CONDITIONAL)` | Paired with [STAGE21_ACCEPTANCE_ADDENDUM.md](./STAGE21_ACCEPTANCE_ADDENDUM.md) (`1.0.0-stage2.1-rc3`) after independent Stage 2.1 `rp-portfolio:0.6.0-rc3` verification and restore to default-off at Helm Rev `57`. |
| `7.0.0-rc4-pending` | `2026-12-08` | Initiating User *(recorded by Release Coordinator)* | `CP2 R2 → SCOPE FROZEN / FINAL RELEASE PREP COMPLETE (§5.4 PENDING)` | Recorded CP2 Round 2 decision (`2026-12-08T19:26:17+08:00`): accepted Stage 2.1 within frozen `>= 2/2` CPU envelope, froze scope, deferred further expansion, and authorized Final Release Preparation (`0.6.0-rc4`, commit `808b1e85`, `DEF-QA-S21-001` & `DEF-QA-S2-006` `VERIFIED_FIXED`, `84/84` QA PASS, `0` open defects, Helm Rev `63` default-off). |
| **`8.0.0-v0.6.0-released`** | **`2026-12-13`** | Initiating User *(recorded by Release Coordinator)* | **`OFFICIAL v0.6.0 RELEASE AUTHORIZED & TAGGED (PILOT ACTIVATION PENDING)`** | Recorded initiating user's explicit authorization (`2026-12-13T22:05:09+08:00`, `"authorize  Official v0.6.0 Release"`): promoted `0.6.0-rc4 → 0.6.0` / Chart `0.3.0` (zero functional diff), built `rp-portfolio:0.6.0` (`sha256:d1b33d11…`, byte-identical UI bundles), deployed strictly default-off at Helm Rev `64` (`rp-portfolio-68476958d5-59xmc`), and created local annotated tag **`v0.6.0`**. **Controlled Pilot Activation checkbox left UNCHECKED (`search.enabled=false`, `search.allowedProjects=""`) awaiting separate explicit project allowlist authorization.** |
