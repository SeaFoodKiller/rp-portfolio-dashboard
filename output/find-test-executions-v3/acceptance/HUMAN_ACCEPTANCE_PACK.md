# Checkpoint 1 (Round 3 — V3.2 Final / V3.3.1) — Human Acceptance Pack: Find Test Executions MVP

> **GOVERNANCE STATUS: `CHECKPOINT 1 (ROUND 3 — V3.2 FINAL / V3.3.1) — PENDING HUMAN ACCEPTANCE BY INITIATING USER`**  
> **Document ID:** `QI-FTE-V3-ACC-001` · **Version:** **`3.0.0-v3.3.1`** · **Date:** `2026-12-06` · **Target Review Time:** `~6 minutes`  
> **Stage:** Pre-Implementation Final Focused Refinement (**ZERO production files modified · Stage 2 coding NOT authorized**)  
> **Non-Delegability Notice:** Per [REPORTPORTAL_V3_AGENT_HANDOFF.md](../../REPORTPORTAL_V3_AGENT_HANDOFF.md#L7-L8), prior discovery `CONDITIONAL GO`, Agent reviews, QA static audits (`AUD-01..49`), and automated Chrome verification **DO NOT** approve V3.2 Final or authorize Stage 2 implementation. **Only an explicit confirmation message from the initiating user unlocks coding.**  
> **History:** Round 1 (`2026-12-06T09:27:06+08:00`) selected Option C search/filter + Option B investigation (retiring Option A) → Round 2 (`2026-12-06T16:58:27+08:00`) accepted V3.2 direction and requested focused refinements **`FINAL-01..08`** → Round 3 delivers **`option-hybrid-v33.html` (`V3.3.1`)** with **`0` open defects** and V3.2.1 preserved untouched for side-by-side review.  
> **Sign-Off Ledger (Round 3 Blank / Pending):** [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md)  
> **Repository Baseline:** `v1.1-product-craft` @ `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`v0.5.7`, Helm `0.2.1` rev `18`) · Upstream `service-api:5.15.6` · `postgres:18.6`

---

## 1. Interactive Prototype Links & 1-Command Local Preview (`100%` Offline)

Zero external CDN/font/CORS calls. Serve the **parent** `output/find-test-executions-v3/` directory so **all `27 / 27` Hub links** (including `../design/*.md`) return HTTP `200`.

| Surface | Relative Link | Direct `file://` Link | Local HTTP URL *(command below)* |
|---|---|---|---|
| **★ V3.2 Final (`V3.3.1`) *(Featured Candidate)*** | [option-hybrid-v33.html](../prototype/option-hybrid-v33.html) | [file://…/option-hybrid-v33.html](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/option-hybrid-v33.html) | `http://127.0.0.1:8765/prototype/option-hybrid-v33.html` |
| **V3.2.1 Baseline *(Untouched Comparison)*** | [option-hybrid-final.html](../prototype/option-hybrid-final.html) | [file://…/option-hybrid-final.html](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/option-hybrid-final.html) | `http://127.0.0.1:8765/prototype/option-hybrid-final.html` |
| **Updated Comparison Hub** | [prototype/index.html](../prototype/index.html) | [file://…/index.html](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/index.html) | `http://127.0.0.1:8765/prototype/index.html` |
| **V3.1 Archive *(Untouched Reference)*** | [Opt A](../prototype/option-a-workspace-sheet.html) · [Opt B](../prototype/option-b-split-drawer.html) · [Opt C](../prototype/option-c-command-focus.html) | [A](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/option-a-workspace-sheet.html) · [B](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/option-b-split-drawer.html) · [C](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/option-c-command-focus.html) | `/prototype/option-{a,b,c}-*.html` |

```zsh
python3 -m http.server 8765 --bind 127.0.0.1 --directory /Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3
```
Open **`http://127.0.0.1:8765/prototype/index.html`** or **`/prototype/option-hybrid-v33.html`**.

### Verified Deep-Link Shortcuts (`shared-engine.js:1515` + `option-hybrid-v33.html:3664,3674` · **use `locale`, NOT `lang`**)
Supported keys: `view`, `project`, `theme`, `locale` (`en|zh-CN|zh-TW`), `density`, `harness` (`open|collapsed`), `page`, `preset` (`flagship|page3|orQuery|heavy|longLog|tcid|empty|historical|long|interrupted|defaultEmpty`), `state` (`normal|consec_unavail|slow|partial_cap|partial_launch_fail|path_d_unconfigured|err_409_deleted|err_409_modified|path_d_operator|err_429|err_410|err_504|err_502|err_403_revoked`), `popover` (`status|window|lattr|iattr|chips|context`), `detail` (`open|expand|overlay`), `row` (`1..N`).

- **Compound `OR` Query (`FINAL-06`):** `?preset=orQuery` *(add `&popover=lattr` for logic cue)*
- **Heavy 13-Chip Overflow:** `?preset=heavy`
- **Consecutive Unavailable (`FINAL-07`):** `?state=consec_unavail&page=3` *(or `&row=108` to open Row 108 directly!)*
- **22-Line Long Log in Expand:** `?preset=longLog&detail=expand`
- **Second Project (`payments-api`, Path D):** `?project=payments-api`
- **Dark Mode + `zh-TW` (`zh-HK`):** `?locale=zh-TW&theme=dark`
- **From Dashboard (`/` & Option 2 entry):** `?view=dashboard`

---

## 2. `FINAL-01..08` Resolution & Side-by-Side A/B Measurements (`V3.2.1 → V3.2 Final / V3.3.1`)

### 2.1 Eight Focused Refinements ([V32_FINAL_REFINEMENT_NOTES.md](../design/V32_FINAL_REFINEMENT_NOTES.md) · **All `8 / 8` PASS**)

| ID | V3.2.1 Friction | V3.2 Final (`option-hybrid-v33.html`) Fix | Real Chrome `158.0.8127.108` Proof |
|---|---|---|---|
| **`FINAL-01`** | `Executed` sat far right (`~1,240–1,636 px` from `Scenario`). | Column order **`Scenario \| Status \| Executed \| Launch \| Tags \| RP`** (`startTime_desc` sole enabled sort). | `Executed` scan distance **`−47.7%` to `−50.1%`** (`1240→649 px` @1440, `1636→817 px` @1920); title gap **`−68.7%` to `−76.7%`**. |
| **`FINAL-02`** | `● Failed` + `TI` stacked vertically; dead gap before `Executed`. | Single-line **`.hyb-stat-inline`** (`118 px` col) + fluid `<colgroup>` reallocating space to `Tags` & `Scenario`. | **`0` Status+Defect wraps** across `28/28` runs (even `1024×576`) & `50/50` `interrupted` rows; **`+1` full Browse row** at `1440`/`1728`/`1920`. |
| **`FINAL-03`** | Only scenario-name `<button>` opened detail. | Safe delegated **`dblclick`** on Browse rows + **full-card single-click** in Split (`DEF-V33-002` fixed). | Protects interactive children, `.hyb-selectable` copyable tokens (`testCaseId`, `#itemId`, `#launchId`, `paramsLabel`), and `> 6 px` drags (`250 ms` release debounce). |
| **`FINAL-04`** | `1800 px` sheet stretched KPIs at `1920`; flat rail contrast. | Sheet cap **`1800 → 1680 px`** (`SPLIT_MIN_WIDTH = 1160 px`); recessed **`--sunken`** left rail w/ transparent inactive tag borders vs lifted `--surface` active card. | Unified **`980 px` Split right reading edge (`Δ 0 px` across `6/6` Inspector cards at `1920`)**; `Expand` stays full width (`1626 px`). |
| **`FINAL-05`** | Bare flags & build hashes eclipsed categorical dims. | Domain-neutral **`rankSemanticTags()`** (`0` clearing keywords): Tier 0 sibling-diff & Tier 1 `OR` first; penalizes bare flags (`−30`) & opaque hashes/versions (`−28`). | Displays **`2L + 2C`** (`≥1220 px`, `1L+1C` below); folds constant single-value filters into `+NL/+NC` tooltip (`clearing` & `payments-api`). |
| **`FINAL-06`** | Launch `OR` tags looked identical to `AND` tags. | **`groupDiffChips()`** merges same-key Launch tags into unified **compound `OR` chip** (`L env: sit × OR uat ×`) + quiet **`AND`** separators & popover logic cues. | Per-value `×`/`↺` works; `layoutChipTray()` stop-on-first-overflow **`overflowed` latch** verified (`0` orphan `AND`, `0` out-of-order chips `1024..1440`). |
| **`FINAL-07`** | Stepping onto unavailable row left prior item looking live. | **Target-Mismatch Banner** (`REQUESTED` vs `STILL SHOWING`) + dashed dimmed **`.hyb-retained-frame`** + **`Skip to next available →`** (across consecutive unavailable rows), `Stay`, `Close preview`. | **`scrollIntoView`** keeps Rows `108` + `109` + `110` all visible together (`DEF-V33-003`); Dark **`REQUESTED` `2.21:1 → 7.89:1` AAA!** (`DEF-V33-001`); CJK `第 109 行`/`第 109 列`. |
| **`FINAL-08`** | `148` repeated `3×`; Split subbar truncated (`DEF-V32-009`). | Concise `1–50 of ≤148` + qualitative badge; clean footer `Page 1 · 1–50`; single-attempt ribbon (`Duration 2.1s · Single attempt`); concise `LAUNCH TAGS (#id)`. | `148` count **`3× → 1×`**; **`0 / 14` Split subbar ellipses**; warm amber **`[Bounded]` badge (`6.11:1` Light / `7.37:1` Dark AAA)** (`DEF-V33-004`). |

### 2.2 Direct Chrome `158.0.8127.108` A/B Table (`clearing` Flagship, Compact, `harness=collapsed`)

| Metric | `1280×720` (`V3.2.1 → V3.3.1`) | `1440×900` (`V3.2.1 → V3.3.1`) | `1728×1117` (`V3.2.1 → V3.3.1`) | `1920×1080` (`V3.2.1 → V3.3.1`) |
|---|---|---|---|---|
| **Sheet W / Table H** | `1248 → 1235 px` · `520 px` (`72.2%`) | `1404 → 1390 px` · `700 px` (`77.8%`) | `1685 → 1668 px` · `874 px` (`78.2%`) | `1800 →` **`1680 px`** · `874 px` (`80.9%`) |
| **Browse Rows (eq) · Avg H** | `8+1 (8.69) →` **`8+1 (8.75)`** · `52.5 px` | `12+1 (12.71) →` **`13+1 (13.47)`** · `47.9 px` | `17+1 (17.37) →` **`18+1 (18.18)`** · `46.2 px` | `17+0 (17.0) →` **`18+1 (18.18)`** · `46.2 px` |
| **`Executed − Scenario` (px)** | `1084 →` **`560`** *(−48.3%)* | `1240 →` **`649`** *(−47.7%)* | `1520 →` **`810`** *(−46.7%)* | `1636 →` **`817`** *(−50.1%)* |
| **Title-End → `Executed` Gap** | `679 →` **`158 px`** *(−76.7%)* | `814 →` **`228 px`** *(−72.0%)* | `1062 →` **`358 px`** *(−66.3%)* | `1163 →` **`364 px`** *(−68.7%)* |
| **Stacked `Status+Defect`** | `9 →` **`0`** | `13 →` **`0`** | `18 →` **`0`** | `17 →` **`0`** |
| **Split `L \| R` (px) · Rows** | `407\|826` · **`4+1`** (`cTrunc 0/12`) | `458\|930` · **`6+1`** (`cTrunc 0/12`) | `512\|1154` · **`8+1`** (`cTrunc 0/12`) | `512\|1166` · **`8+1`** (`cTrunc 0/12`) |
| **Inspector Reading Width** | `782 / 782 px` | `886 / 886 px` | **`980 / 980 px`** | **`980 / 980 px`** *(`Δ 0 px`)* |
| **`148` Count · Split Ellipsis** | `3 →` **`1`** · `true →` **`false`** | `3 →` **`1`** · `true →` **`false`** | `3 →` **`1`** · `false` | `3 →` **`1`** · `false` |

*125% Zoom (`{ viewport: round(W/1.25)×round(H/1.25), deviceScaleFactor: 1.25 }` — excludes browser tab chrome, base `1×` DPR): **`1024×576`** = `5+1 (5.31)` `overlay 780 px` · **`1152×720`** = `7+1 (7.10)` `overlay 780 px` · **`1536×864`** = `12+1 (12.65)` `split 488|992` (`6+1` rows) — **`0` Status wraps & `111 px` locked header (`b3=34 px`) everywhere** (`41 px` 1-line sticky footer).*

### 2.3 All **`19 / 19`** Fresh V3.3.1 Screenshots ([`ux-verification/screenshots-v33/`](../ux-verification/screenshots-v33/))

| Group | Direct Screenshot Links |
|---|---|
| **Hub & Browse (`1280`–`1920`)** | [v33_hub_1440.png](../ux-verification/screenshots-v33/v33_hub_1440.png) · [v33_1280x720_browse.png](../ux-verification/screenshots-v33/v33_1280x720_browse.png) · [v33_1440x900_browse.png](../ux-verification/screenshots-v33/v33_1440x900_browse.png) · [v33_1920x1080_browse.png](../ux-verification/screenshots-v33/v33_1920x1080_browse.png) |
| **Split & Expand (`1280`–`1920`)** | [v33_1280x720_split_p3.png](../ux-verification/screenshots-v33/v33_1280x720_split_p3.png) · [v33_1440x900_split_p3.png](../ux-verification/screenshots-v33/v33_1440x900_split_p3.png) · [v33_1728x1117_split_p3.png](../ux-verification/screenshots-v33/v33_1728x1117_split_p3.png) · [v33_1920x1080_split_p3.png](../ux-verification/screenshots-v33/v33_1920x1080_split_p3.png) · [v33_1440x900_expand_longlog.png](../ux-verification/screenshots-v33/v33_1440x900_expand_longlog.png) |
| **Compound `OR` & Overflow** | [v33_1440x900_or_query.png](../ux-verification/screenshots-v33/v33_1440x900_or_query.png) · [v33_1440x900_or_popover.png](../ux-verification/screenshots-v33/v33_1440x900_or_popover.png) · [v33_1440x900_heavy_overflow.png](../ux-verification/screenshots-v33/v33_1440x900_heavy_overflow.png) |
| **Consecutive Unavailable** | [v33_1440x900_consec_unavail.png](../ux-verification/screenshots-v33/v33_1440x900_consec_unavail.png) · [v33_dark_consec_unavail_1440.png](../ux-verification/screenshots-v33/v33_dark_consec_unavail_1440.png) |
| **`125%` Zoom · Path D · i18n** | [v33_1280_zoom125_browse.png](../ux-verification/screenshots-v33/v33_1280_zoom125_browse.png) · [v33_1440_zoom125_browse.png](../ux-verification/screenshots-v33/v33_1440_zoom125_browse.png) · [v33_payments_pathd_1440.png](../ux-verification/screenshots-v33/v33_payments_pathd_1440.png) · [v33_zhCN_browse_1440.png](../ux-verification/screenshots-v33/v33_zhCN_browse_1440.png) · [v33_dark_zhTW_split_1440.png](../ux-verification/screenshots-v33/v33_dark_zhTW_split_1440.png) |

---

## 3. Fast 6-Minute Focused Walkthrough (`FINAL-01..08` Side-by-Side vs. V3.2.1)

Open **`index.html`** and launch **V3.2 Final (`option-hybrid-v33.html`)** beside **V3.2.1 (`option-hybrid-final.html`)**:

| # | Time | Focus | Try This | Verify |
|---:|---:|---|---|---|
| **1** | `1 min` | **Scan order, single-line Status & economy** (`FINAL-01/02/05/08`) | Open default `clearing` Browse beside V3.2.1 at `1440` or `1920`. | `Scenario \| Status \| Executed \| Launch \| Tags \| RP`; `● Failed TI` on 1 line; `+1` full row (`13+1` @1440); categorical `2L+2C` tags ahead of bare flags/build strings; `148` shown **once** (`1–50 of ≤148` + `[Verifying]`). |
| **2** | `1 min` | **Safe row double-click & ID copy** (`FINAL-03`) | Double-click a `testCaseId` / `#itemId` token, then double-click blank `<td>` padding; click `← Back` (`Esc`). | Token selects for copy (does **not** open detail); blank padding opens exact record w/ no stray highlight. Return restores **Page, draft, focus & `Δ 0 px` scroll**. |
| **3** | `1 min` | **Split poise & 3-detail Page 3 flow** (`FINAL-04/08`) | Add an uncommitted draft tag, go to **Page 3**, open 3 rows via **full-card click** & **`J`/`K`**. Try single-attempt vs retried row + `Expand` (`?preset=longLog&detail=expand`). | Recessed `--sunken` rail w/ quiet borderless inactive tags vs white active card; `0` Split subbar ellipsis; unified **`980 px`** reading edge at `1728`/`1920`; `Duration 2.1s · Single attempt` ribbon; `Expand` `No wrap` fade cue; `Esc` returns cleanly. |
| **4** | `1 min` | **Compound `OR` chip & `AND` overflow** (`FINAL-06`) | Open **`?preset=orQuery`** (and `?popover=lattr`), remove 1 value (`×`), restore (`↺`); then check **`?preset=heavy`**. | Single dark navy `[L] env: [sit ×] OR [uat ×]` chip separated by quiet `AND` tokens; plain logic cues inside Launch/Case popovers; `+N more ▾` hides contiguous tail w/ `0` trailing orphan `AND`. |
| **5** | `1 min` | **Consecutive unavailable rows** (`FINAL-07`) | Open **`?page=3&row=108&state=consec_unavail`**. Press **`↓ Next`** twice (`109 [403]` → `110 [404]`), toggle **Dark**, click **`Skip to next available →`**, test `Stay` & `Close preview`. | Clear **`REQUESTED`** (`7.89:1` Dark AAA) vs **`STILL SHOWING`** banner + dimmed dashed retained frame; Rows `108`, `109`, `110` **all visible together** in left rail; bidirectional skip jumps cleanly to `111` / `108` (`0` sibling substitution). |
| **6** | `1 min` | **`payments-api`, Dashboard `/` & i18n** | Switch to **`payments-api`**, switch **`en-GB`/`zh-CN`/`zh-TW`** + **Dark**, check **`?view=dashboard`** (`/` & `Shift+Enter`). | Instant wipe; warm amber **`[Bounded]`** badge w/ tooltip; generic flat tags (`service:`, `region:`); localized **`第 109 行`** / **`第 109 列`**; Dashboard `#4235` stays untouched. |

---

## 4. Independent Evidence Summary & Transparent Disclosures

| Track | Artifact & Version | Verdict | Key Verified Metrics / Notes |
|---|---|---|---|
| **UX Browser Audit** | [UX_VERIFICATION_V33.md](../ux-verification/UX_VERIFICATION_V33.md) (Chrome `158.0.8127.108`) | **`PASS — READY FOR HUMAN ACCEPTANCE REVIEW`** | **`0` open defects (`0 P0 · 0 P1 · 0 P2 · 0 P3`!)** · `6/6` `DEF-V33-001..006` & QA-Low-1/2 fixed · `28/28` viewports `0 px` ovf · `8/8` `FINAL-01..08` PASS · `25/25` Light & `25/25` Dark WCAG AA · `27/27` Hub links `200` · `4/4` untouched baselines PASS · `716` reqs, `0` errors. |
| **Backend Contract** | [BACKEND_CONTRACT_V3.md](../contract/BACKEND_CONTRACT_V3.md) (`3.0.0-rc2`) | **100% UNCHANGED** | `0` new APIs or schema changes; `6/6 CON-*` fixed (`20/20` JSON valid). [V32_COMPATIBILITY_REVIEW.md](../contract/V32_COMPATIBILITY_REVIEW.md) Stage 2 notes **`DEV-V32-02..07`** retained (`20`-log cap `logTime,DESC`, rapid `J`/`K` `AbortController`, `Map`/`Set` in TS `rankSemanticTags()`). |
| **QA Inventory & Static Audit** | [TEST_CASE_INVENTORY.md](../qa/TEST_CASE_INVENTORY.md) · [CONTRACT_COVERAGE_REVIEW.md §9](../qa/CONTRACT_COVERAGE_REVIEW.md#L219-L236) (`3.3.0-rc1`) | **`84 / 84 BLOCKED`** *(live prod)* | `81` preserved + `TC-UX-017..019` · **`prototype_ux_v33_status: 19/19 PASS`** (`v32: 16/16`, `v31: 11/11`) · **`AUD-01..49: 41/49 PASS`**, `0` errors (`5/5` V3.3.1 checks PASS; `357/357/357` i18n; `8` unchanged Stage 2/mock quirks: `DIV-08,10,11,12,17` + partial `DIV-16` `#rp-mock`). |

- **Transparent audit hygiene notes (non-defect):** (a) Hub table cell `index.html:771` still reads *"Pending final Chrome re-check"* (Chrome `158` is now complete: **`13+1` [eq `13.47`]**); (b) in raw `metrics-v33.json`, `3` automated `v331PatchChecks.*.pass` helper booleans read `false` for benign script/framing reasons documented in [UX_VERIFICATION_V33.md §4](../ux-verification/UX_VERIFICATION_V33.md#L90-L101): `def002` clicked inside the intentional `250 ms` drag-release cooldown (clean click probe → `91002`), `def005` reflects `16 px` inner padding on `.hyb-retained-frame` in `consec_unavail` (normal Split is `6/6` flush `980 px` `Δ 0 px`), and `def006` saw the accurate `≥1180px` label inside the preserved V3.2.1 baseline column (`index.html:780`).
- **Mock vs. Discovery POC vs. Live Staging Boundary:** Offline mock data (`clearing`: `28L / 324` leaves, `orQuery=103`; `payments-api`: `23L / 154` leaves; simulated `200/540` & `12/20` banners) and Discovery POC (`qi-fte-poc` `540L / 43,200`, promoted **`ADMIN`** `nick`; `Tier XL` `129,600` & `Stress` `300,000` **`UNEXECUTED`**) are **NOT** release sign-off evidence. **Unexecuted offline items:** live VoiceOver/NVDA verbal review, physical `2×` Retina `Cmd+` zoom, and all Stage 2 isolated staging gates ([STAGING_RELEASE_EVIDENCE_PLAN.md](../qa/STAGING_RELEASE_EVIDENCE_PLAN.md): `TC-STG-001..006` — real non-admin `PM`/`MEMBER`/`CUSTOMER`/`OPERATOR` RBAC, tuple reconciliation + `STOPPED`/`CANCELLED` + sort checks, PostgreSQL `18.6` `statement_timeout` [baseline `0`!] & disconnect cancel probe, repeated `≥60 s` CI soak [`≤10%` drop, `<5%` `429`, `P95 ≤3s / ≤8s`], live `Recreate` rollout `≤1` pod & `<30 s` kill switch).
- **Pre-existing untouched baseline notes ([BASELINE_CHECK.md](../BASELINE_CHECK.md)):** `BUG-EXT-01` (`bff/src/rpClient.ts:327`, bypassed by V3), `rp-traefik` Helm rev `1` `status: failed` (pod running, HTTP `200`), missing `output/*.zip`, local SDK `crr-2.0.2`.

---

## 5. Open Decisions for Checkpoint 1 Round 3 Reply

| # | Decision Topic | Recommended Default | Alternative(s) |
|---:|---|---|---|
| **1** | **Design Approval** | **Approve V3.2 Final (`option-hybrid-v33.html`) & authorize Stage 2** *(pauses again at Stop Point 2 before pilot)* | **Request further revisions** · **Reject / Stop** |
| **2** | **`1280×720` Split threshold** | **Keep `SPLIT_MIN_WIDTH = 1160 px`** (`407\|826`, `4+1` unclipped cards, `41 px` footer) | Force **Overlay** drawer at `1280×720` |
| **3a** | **Repeated same-key `iattr`** | Reject w/ **`400 item_same_key_unsupported`** *(prevents silent `AND`/`OR` drift)* | Allow explicit same-key `AND` |
| **3b** | **Cross-request search cache** | **Omit in MVP** *(RBAC safety + `256 MiB` pod RAM; return cache = `0` calls)* | Short TTL keyed by `effectiveAuthScopeKey` |
| **3c** | **Helm rollout strategy (`c=1`)** | **`strategy.type: Recreate`** (`~5–15 s` upgrade gap, `replicaCount <= 1` guard) | K8s `Lease` coordinator (new ServiceAccount RBAC) |
| **3d** | **Undeclared restart boundary** | Accept read-only caveat + declare `searchAnchorFilters.<p>.expected: true` in runbook | Require every project declared (no auto Path D) |
| **3e** | **TOCTOU anchor post-check** | **`SEARCH_ANCHOR_POSTCHECK=true`** (`+15–20 ms`; ABA unprovable via HTTP) | Disable (`false`) |
| **3f** | **`DEV-V32-02` log truncation** | Optional `logsTruncated`/`logsTotalCount`/`logsLimitApplied` (`<= 50`) + `8 KiB` cap | Fixed `20` entries w/ no truncation hint |
| **3g** | **`DIV-09` sibling scope** | Page-local `fte-page-siblings` (*"On this page only"*), `ambiguousLaunchRecords: []` | Add on-demand `"Load full launch context"` |

Reply in conversation with **`Approve V3.2 Final — accept recommended defaults`** (or list overrides), **`Request revisions: <details>`**, or **`Reject / Stop`**. Logged verbatim in [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md).

---

## 6. Stage 1 Artifact Index

| Category | File(s) | Version / Notes |
|---|---|---|
| **Governance & Baseline** | [REPORTPORTAL_V3_AGENT_HANDOFF.md](../../REPORTPORTAL_V3_AGENT_HANDOFF.md) · [README.md](../README.md) · [BASELINE_CHECK.md](../BASELINE_CHECK.md) | 2 Stop Points · Git `bfdc56b` (`v0.5.7`) |
| **Acceptance (Round 3)** | [HUMAN_ACCEPTANCE_PACK.md](./HUMAN_ACCEPTANCE_PACK.md) · [HUMAN_ACCEPTANCE_RECORD.md](./HUMAN_ACCEPTANCE_RECORD.md) | `3.0.0-v3.3.1` / `3.0.0-pending` (**`PENDING`**) |
| **Design Notes** | [V32_FINAL_REFINEMENT_NOTES.md](../design/V32_FINAL_REFINEMENT_NOTES.md) · [V32_DESIGN_SPEC.md](../design/V32_DESIGN_SPEC.md) · [V3_DESIGN_EXPLORATION.md](../design/V3_DESIGN_EXPLORATION.md) | `FINAL-01..08` + V3.2 & V3.1 archives |
| **Prototypes (Offline)** | [option-hybrid-v33.html](../prototype/option-hybrid-v33.html) · [option-hybrid-final.html](../prototype/option-hybrid-final.html) · [index.html](../prototype/index.html) · [Opt A](../prototype/option-a-workspace-sheet.html) · [Opt B](../prototype/option-b-split-drawer.html) · [Opt C](../prototype/option-c-command-focus.html) | Shared: [tokens](../prototype/shared-tokens.css), [data](../prototype/shared-data.js), [i18n](../prototype/shared-i18n.js), [engine](../prototype/shared-engine.js) |
| **Contract & Compat** | [BACKEND_CONTRACT_V3.md](../contract/BACKEND_CONTRACT_V3.md) · [API_SCHEMA_V3.md](../contract/API_SCHEMA_V3.md) · [CONCURRENCY_AND_ROLLOUT_V3.md](../contract/CONCURRENCY_AND_ROLLOUT_V3.md) · [CONTRACT_DIFF_V2_TO_V3.md](../contract/CONTRACT_DIFF_V2_TO_V3.md) · [V32_COMPATIBILITY_REVIEW.md](../contract/V32_COMPATIBILITY_REVIEW.md) | `3.0.0-rc2` unchanged (`DIFF`: `rc1`) |
| **UX Verification** | [UX_VERIFICATION_V33.md](../ux-verification/UX_VERIFICATION_V33.md) · [metrics-v33.json](../ux-verification/metrics-v33.json) · [verify_v33.mjs](../ux-verification/verify_v33.mjs) | `19` PNGs (`0` open defects) · Archives: [V3.2](../ux-verification/UX_VERIFICATION_V32.md), [V3.1](../ux-verification/UX_VERIFICATION_REPORT.md) |
| **QA Inventory & Audit** | [TEST_CASE_INVENTORY.md](../qa/TEST_CASE_INVENTORY.md) · [test-cases.json](../qa/test-cases.json) · [CONTRACT_COVERAGE_REVIEW.md](../qa/CONTRACT_COVERAGE_REVIEW.md) · [prototype-engine-audit.json](../qa/evidence/prototype-engine-audit.json) · [STAGING_RELEASE_EVIDENCE_PLAN.md](../qa/STAGING_RELEASE_EVIDENCE_PLAN.md) | `3.3.0-rc1` (`84/84 BLOCKED`, `41/49 AUD-* PASS`) |
