# Independent Stage 2 Live UX Verification Report — **Find Test Executions MVP (`0.6.0-rc1 → 0.6.0-rc2`)**

> **Stage:** Stage 2 — Live Deployed Staging Application UX Evaluation & `rc2` Re-Verification *(React SPA + BFF + ReportPortal `5.15.6` plugin iframe — NOT offline prototype!)*  
> **Audit Trail:** **`0.6.0-rc1`** (Helm Rev `25`, pod `rp-portfolio-644997564f-zpsgr`, `FAIL` — `14/19` PASS, `1 P0 · 1 P1 · 3 P2 · 3 P3`) → **`0.6.0-rc2`** (Helm Rev `26`, pod `rp-portfolio-c6c4f8998-29cxt`, `sha256:600c74478388f32808804389d0792ca2c77a65671eefc454d284b32bb1f120d4`, `search.maxLaunches=50`, `abortDrainHoldHeavyMs=8000`, `strategy=Recreate`, `grace=30s` — **`PASS` · `19/19` `TC-UX-*` PASS · `0` open defects!**)  
> **Target Environment:** `http://rp-2607.localhost:18080/portfolio/` & embedded RP UI `http://rp-2607.localhost:18080/ui/#qi-fte-poc/plugin/project-quality`  
> **Approved Design Reference:** [`option-hybrid-v33.html`](../../prototype/option-hybrid-v33.html) (`V3.2 Final / V3.3.1`, Checkpoint 1 approved `2026-12-06T18:07:45+08:00`) + [`STAGE2_DESIGN_GUIDANCE.md`](../../design/STAGE2_DESIGN_GUIDANCE.md)  
> **Role:** Independent UX Verification Agent (`stage2-ux-verifier`, strictly independent from implementation engineers)  
> **Date:** `2026-12-06`  
> **Production / Contract / Prototype / QA Files Modified:** **ZERO** *(all deliverables written exclusively inside `output/find-test-executions-v3/ux-verification/stage2/`)*  
> **Secrets / Tokens Persisted:** **ZERO** *(viewer JWT obtained strictly in-memory via env vars `RP_USER`/`RP_PASS`; read-only browsing / `GET` queries only; zero ReportPortal data mutated)*  
> **Human Acceptance Status:** **Stop Point 2 OPEN — Pilot / Production Rollout NOT AUTHORIZED** *(automated & agent audits never substitute for explicit initiating-user confirmation)*  
> **Updated Stage 2 UX Verdict (`0.6.0-rc2`):** **`PASS — ALL 8 DEFECTS VERIFIED_FIXED (`0 P0 · 0 P1 · 0 P2 · 0 P3` OPEN)`**

---

## Executive Summary (`rc1 → rc2`)

In the initial **`0.6.0-rc1`** audit, standalone visual craft matched or exceeded approved `option-hybrid-v33.html` (`14+1` vs `13+1` rows at `1440×900`, `40 px` adaptive Split hysteresis, zero flag-off leakage, `34/34` Light & `34/34` Dark WCAG AA/AAA, clean `346`-char unbreakable Cucumber wrapping, `UX-POLISH-01` `800 px` / `980 px` adaptive composition), **but live real-Chrome testing caught `8` defects (`1 P0 · 1 P1 · 3 P2 · 3 P3`)**, headlined by:
- **`DEF-S2-001` (`P0`):** `<form>` submission blocked inside ReportPortal's sandboxed iframe (`sandbox="allow-same-origin allow-scripts allow-popups"`, missing `allow-forms`).
- **`DEF-S2-002` (`P1`):** Recycled `<button>` without `key` turning header `Cancel` into an immediate duplicate `/executions/search` submit.
- **`DEF-S2-003..005` (`P2`):** `0`-match capped cap-badge omission, `Passed AND Failed` multi-status separator, and raw UTC log timestamps (`8 h` skew in `UTC+8`).
- **`DEF-S2-006..008` (`P3`):** Duplicate Browse cap ratio, `429`/uncapped Path D copy, and `Expand` `280 px` min-height on 1-line logs.

**Following redeployment as `rp-portfolio:0.6.0-rc2` (Helm Rev `26`, calibrated `search.maxLaunches=50`), targeted live Chrome `158.0.8127.108` re-verification ([`verify_live_stage2_rc2.mjs`](./verify_live_stage2_rc2.mjs)) confirmed ALL `8 / 8` defects (`DEF-S2-001..008`) are `VERIFIED_FIXED` with ZERO regressions (`8/8` refreshed `rc2_*.png` visually inspected via `read_file`).**

| Metric / Suite | `0.6.0-rc1` (Rev 25) | **`0.6.0-rc2` (Rev 26)** |
|---|---:|---:|
| **`TC-UX-001..019` Totals** | `14 PASS · 5 FAIL · 0 BLOCKED` | **`19 PASS · 0 FAIL · 0 BLOCKED · 0 NOT_RUN`** *(incl. 3 fault-injected UI verified: `008` cancel, `011` err states, `019` mismatch/skip)* |
| **Open Stage 2 Defects (`P0 / P1 / P2 / P3`)** | `1 / 1 / 3 / 3` *(8 open)* | **`0 / 0 / 0 / 0`** *(8/8 `VERIFIED_FIXED`!)* |
| **Live Embedded RP Iframe Search (`Enter` + `Search`)** | FAIL (`DEF-S2-001` blocked `<form>`) | **PASS** (`0` `<form>`, `0` sandbox errors, `50` rows via `Enter` & `50` rows via click!) |
| **Header `Cancel` Abort (Empty & Non-Empty)** | FAIL (`DEF-S2-002`, `1 → 2` reqs) | **PASS** (`1 → 1` reqs both cases; `"Search cancelled."` empty vs preserved non-empty) |
| **Flag-Off Zero-UI (`risk`, `trading`)** | PASS (`0` UI, `0` lazy chunks) | **PASS** *(re-verified on `risk`: `0` btn, `0` pop, `0` lazy chunks, `0` errs)* |
| **Zero Prototype Harness Check (`qi-fte-poc`, `clearing`)** | PASS | **PASS** |
| **Existing Dashboard Regression (`clearing` + `stress`)** | PASS (`100%` ctx invariant) | **PASS** *(re-verified `clearing`: ctx JSON identical)* |
| **`qi-fte-poc` `50L` P1→P3 + 6-Pt Return** | PASS (`200L` cap) | **PASS** *(`50L` cap confirmed, opaque cursor, cached Prev/Next, `Δ 0 px`, exact focus)* |
| **Viewport & 125% Zoom Matrix (`7` viewports)** | PASS (`0/0` ovf, `28/28` popovers) | **PASS** *(preserved from `rc1`)* |
| **Dynamic Resize + `40 px` Hysteresis** | PASS (`0` reqs, `Δ 0 px`) | **PASS** *(preserved from `rc1`)* |
| **Locale × Theme × Density (`en`/`zh-CN`/`zh-TW`)** | PASS (`12/12` clean) | **PASS** *(re-verified `en`, `zh-CN`, `zh-TW` new strings: `0` raw keys, `0` broken ICU)* |
| **WCAG AA Contrast Audit (Live Computed)** | `34/34` Light · `34/34` Dark | **`44/44` Light · `43/43` Dark** *(+9 Light & +9 Dark compound `OR` chip checks + `6.11:1` 0-match badge — ALL AA/AAA!)* |
| **Screenshots Captured & Visually Inspected (`read_file`)** | `25 / 25` (`s2_*.png`) | **`33 / 33` inspected** (`25` `rc1` + `8` `rc2_*.png`) |

---

## 1. Environment, Browser, Zoom Method & Disclosures

| Item | Verified Value |
|---|---|
| **Staging URL (Standalone)** | `http://rp-2607.localhost:18080/portfolio/#/project/<slug>/<mode>` *(note: `#project=risk` is not parsed by `route.ts`, which routes `#/project/<slug>/<mode>` and defaults unknown hashes to Portfolio Overview)* |
| **Staging URL (Embedded RP)** | `http://rp-2607.localhost:18080/ui/#qi-fte-poc/plugin/project-quality` → `<iframe src="/portfolio/?embed=rp&app=project" sandbox="allow-same-origin allow-scripts allow-popups">` |
| **Browser & Runtime** | Real **Google Chrome `158.0.8127.108`** (headless, `--no-proxy-server`) · Node `v22.14.0` · `/Users/nick/node_modules/playwright-core` |
| **Host Timezone / Locale** | `Asia/Shanghai` (`UTC+8`) · explicit browser context locales `en-GB`, `zh-CN`, `zh-HK` |
| **125% Zoom Method** | Playwright `{ viewport: { width: Math.round(W/1.25), height: Math.round(H/1.25) }, deviceScaleFactor: 1.25 }` → **`1024×576`** (`1280@125%`), **`1152×720`** (`1440@125%`), **`1536×864`** (`1920@125%`). *Limitations vs native macOS Retina `Cmd+`:* excludes browser tab/URL chrome, uses base DPR `1×` (`1.25` vs `2.5`), Blink subpixel hairline rounding may differ `≤ 1 px`. |
| **Concurrency Guard (`c = 1`)** | All UI searches executed sequentially with `≥ 250–300 ms` gap. During the run, **6 transient live `429 search_busy`** responses (`Retry-After: 1–3 s`) occurred and auto-retried cleanly (confirming live BFF permit/drain protection; logged in [`metrics-stage2.json`](./metrics-stage2.json)). |
| **Fault-Injected Checks** | To preserve strictly read-only staging data, isolated client-side Playwright `page.route()` mocks tested: `403 item_forbidden`, `404 target_not_found`, slow-query `Cancel`, `429 search_busy` (`Retry-After: 2`), and `403 project_forbidden`. All are explicitly labeled **`fault-injected UI verified`** below. |
| **Live Staging Projects Tested** | **Enabled:** `qi-fte-poc` *(Strategy A+, anchor `qi-all-default-launches`, `539` candidates in 90d / `200` cap)*, `clearing` *(governed, unconfigured → Path D `18/57`)*, `qi-ui-stress-validation` *(Path D `4/4` dense 2,000-case launches)*, `nick_personal` *(observed, unconfigured → Path D `13/13`)*. **Disabled (allowlist fail-closed):** `risk`, `trading`. |
| **Unexecuted Scope** | Live screen-reader verbal synthesis (VoiceOver/NVDA), physical Retina `Cmd+` DPI zoom, non-admin RBAC roles (`TC-STG-001` — tested with staging viewer `nick`), PostgreSQL disconnect cancellation & CI soak (`TC-STG-003..005` — covered by QA/backend gates). |
| **Artifacts** | [`verify_live_stage2.mjs`](./verify_live_stage2.mjs) · [`metrics-stage2.json`](./metrics-stage2.json) · [`screenshots/`](./screenshots/) (`25` PNGs) · `STAGE2_UX_VERIFICATION_REPORT.md` |

> *Raw selector caveat logged in `metrics-stage2.json`:* In Suite 5 `detail.splitCardsFullVis`, `[data-testid^="fte-row-"]` matched both the card container (`fte-row-*`) and its inner button (`fte-row-link-*`), doubling the raw DOM count. All Split card counts reported below are **cross-verified directly from the captured PNGs** (`1280`: `4+1`, `1440`: `6+1`/`7`, `1728`/`1920`: `8+1`, `1536`: `6+1`).

---

## 2. Side-by-Side Comparison: Approved `option-hybrid-v33.html` vs. Live Stage 2 React

*(Both measured in real Google Chrome `158.0.8127.108`, Compact density, Light theme, `50` rows/page — `v33.1` on mock `clearing` flagship vs. Live Stage 2 React on real `qi-fte-poc` `FAILED`, `Last 30d`.)*

| Metric | `1280×720` (`v33 → Live`) | `1440×900` (`v33 → Live`) | `1728×1117` (`v33 → Live`) | `1920×1080` (`v33 → Live`) | Delta / Notes |
|---|---|---|---|---|---|
| **Browse Sheet / Canvas W (px)** | `1235 / 1233` → **`1235 / 1233`** | `1390 / 1388` → **`1390 / 1388`** | `1668 / 1666` → **`1668 / 1666`** | `1680 / 1678` → **`1680 / 1678`** | Exact `0 px` parity! |
| **Split Sheet Cap W (px)** | `1235` → **`1229`** | `1390` → **`1382`** | `1668` → **`1600`** | `1680` → **`1600`** | Improved per `UX-POLISH-01` (`min(96vw, 1600px)`) |
| **Header H / Bands 1·2·3 (px)** | `111` → **`111`** (`36·40·34`) | `111` → **`111`** (`36·40·34`) | `111` → **`111`** (`36·40·34`) | `111` → **`111`** (`36·40·34`) | Exact `0 px` parity! |
| **Sticky Footer H (px)** | `41` → **`40`** | `41` → **`40`** | `41` → **`40`** | `41` → **`40`** | Clean `-1 px` |
| **Table Scroll H (% VH)** | `520 (72.2%)` → `516 (71.7%)` | `700 (77.8%)` → `696 (77.3%)` | `874 (78.2%)` → `876 (78.4%)` | `874 (80.9%)` → **`876 (81.1%)`** | Parity (`±4 px`) |
| **Browse Visible Rows (eq)** | `8+1 (8.75)` → **`9+1 (9.12)`** | `13+1 (13.47)` → **`14+1 (14.20)`** | `18+1 (18.18)` → **`18+1 (18.98)`** | `18+1 (18.18)` → **`18+1 (18.98)`** | **+1 row** at `1280` & `1440`! |
| **Avg Row Height (px)** | `52.5` → `53.6` | `47.9` → **`47.1`** | `46.2` → **`44.7`** | `46.2` → **`44.7`** | Slightly crisper density |
| **`Executed.left − Scenario.left`** | `560` → **`557 px`** | `649` → **`647 px`** | `810` → **`808 px`** | `817` → **`815 px`** | Single-saccade scan preserved! |
| **Stacked `Status + Defect`** | `0` → **`0`** | `0` → **`0`** | `0` → **`0`** | `0` → **`0`** | `100%` single-line |
| **Browse `L+C` Tag Cap** | `2L+2C` → **`2L+2C`** | `2L+2C` → **`2L+2C`** | `2L+2C` → **`2L+2C`** | `2L+2C` → **`2L+2C`** | `1L+1C` below `1220 px` (`1024`, `1152`) |
| **Split Panes `L \| R` (px)** | `407\|826` → **`442\|785`** | `458\|930` → **`497\|883`** | `512\|1154` → **`520\|1078`** | `512\|1166` → **`520\|1078`** | Rebalanced toward list per `UX-POLISH-01` |
| **Split Cards Vis (PNG check)** | `4+1` → **`4+1`** | `6+1` → **`6+1 / 7`** | `8+1` → **`8+1`** | `8+1` → **`8+1`** | Parity |
| **Inspector Measure `compact / rich`** | `782` → **`714`** | `886` → **`800`** | `980` → **`800 / 980`** | `980` → **`800 / 980`** | Improved via `UX-POLISH-01`! |
| **Split Subbar Ellipsized** | `false` → **`false`** | `false` → **`false`** | `false` → **`false`** | `false` → **`false`** | `0` clipped across 12 combos |
| **Adaptive Split Threshold** | `1160 px` fixed | `1140 / 1100 px` (`40 px` hysteresis) | — | — | Improved per Decision 2! |

*125% Zoom (`Live Stage 2 React`, `qi-fte-poc` `FAILED 30d`, `50/page`):*
- **`1024×576` (`1280@125%`):** `sheet=1016`, `canvas=1014`, `5+1 (6.20)` rows, `1L+1C`, `0` wraps, `0/0` ovf, **`overlay 760 px`**, `0` popover clips.
- **`1152×720` (`1440@125%`):** `sheet=1112`, `canvas=1110`, `8+1 (8.59)` rows, `1L+1C`, `0` wraps, `0/0` ovf, **`overlay 760 px`**, `0` popover clips ([`s2_zoom125_1152x720_overlay.png`](./screenshots/s2_zoom125_1152x720_overlay.png)).
- **`1536×864` (`1920@125%`):** `sheet=1482`, `canvas=1480`, `14+1 (14.15)` rows, `2L+2C`, `0` wraps, `0/0` ovf, **`split 520|953`**, `compact 800 px`, `0` popover clips.

### What Improved vs. `option-hybrid-v33.html`
- **All prototype harness scaffolding completely stripped** (zero `MOCK PROTOTYPE` bar, zero `V3 bar`, zero `State:`/`Preset:` simulators, zero `#rp-mock`, zero debug globals).
- **Real lazy chunking:** `ExecutionSearchModal-DhoDfZHq.js` + `ExecutionSearchModal-D0QnzSgZ.css` are **not loaded at all** on disabled projects (`risk`, `trading`).
- **Decision 2 `40 px` hysteresis (`1140 / 1100 px`)** works smoothly without edge flicker (`1440→1170 [1121px: split] → 1080 [1040px: overlay] → 1170 [1127px: overlay] → 1440 [1380px: split]`).
- **`UX-POLISH-01` adaptive `compact` (`800 px`) / `rich` (`980 px`) inner measure + 2-col compact metadata dossier** on wide screens (`paneWidth >= 900 px`) + `42 px` slim zero-log placeholder.
- **Real ReportPortal deep links** (`#qi-fte-poc/launches/all/4283/51871/51914/log`) and live opaque `cursor=s1.*` pagination with instant client-side session cache (`← Previous` & revisiting `Next →` both fire `0` network calls!).

### Regressions / Live-Only Gaps vs. `option-hybrid-v33.html`
- **`DEF-S2-001` (`P0`):** `<form>` wrapper breaks primary `Search` & `Enter` inside RP's sandboxed iframe (missing `allow-forms`).
- **`DEF-S2-002` (`P1`):** Recycled `<button>` without `key` turns header `Cancel` into an immediate duplicate search submit.
- **`DEF-S2-003` (`P2`):** `0`-match capped Strategy A+ queries drop the partial-cap badge (`0 · 200 launches` hiding `336`/`508` candidates).
- **`DEF-S2-004` (`P2`):** Multi-selected `Status` chips insert `AND` between mutually exclusive statuses (`Passed AND Failed`).
- **`DEF-S2-005` (`P2`):** Raw ISO UTC slice (`lg.time.slice(11, 19)`) displays `16:03:07` under local `5 Dec, 00:03`.
- **`DEF-S2-006` (`P3`):** `exact_within_bounds` Browse repeats `200/508 launches [200 / 508 launches]` side-by-side (`v33` used concise `200 launches [Cap 200/508]`).

---

## 3. `UX-POLISH-01` Real-Data Evaluation (Short vs. Long Evidence)

Direct side-by-side capture: **[`s2_qifte_compact_vs_rich_1920.png`](./screenshots/s2_qifte_compact_vs_rich_1920.png)** (`1920×1080` Split, sheet capped at **`1600 px`**, left rail **`520 px`**, right inspector **`1078 px`**).

| Real Execution Sample | Log / Retry Shape | `data-evidence-density` | Max Measure W | Log Card W / H | Outer Divider Drift | Visual Assessment |
|---|---|---|---:|---:|---:|---|
| **`qi-fte-poc` `#4299 / #53837`** *(failed, single)* | `1` entry · `1` line (`97 ch`) · no retries | **`compact`** | **`800 px`** | `798 px` | baseline (`520 px`) | Tight, cohesive dossier! Tags (`1.3fr`) + Suite path (`1fr`) pair cleanly side-by-side at `≥900 px` pane (`1536`, `1728`, `1920`), all outer edges flush at `800 px`. ~`242 px` quiet right margin on `1920×1080` — calm, far less cavernous than `1166 px`. |
| **`qi-fte-poc` `PASSED` (zero logs)** | `0` entries (`logsStatus: 'empty'`) | **`compact`** | **`800 px`** | Slim placeholder **`42 px` H** | `0 px` | Never draws a tall empty dark slab! |
| **`qi-fte-poc` `#4299 / #53643`** *(failed, retry `x2`)* | `1` entry (`97 ch`) · **`hasRetries: true`** | **`rich`** | **`980 px`** | `978 px` (`ΔR = 0 px`) | **`0 px`** | Outer Split divider and left heading edge remain rock-steady while stepping from compact → rich! |
| **`qi-ui-stress-validation` `#4281 / #51746`** | `1` entry · **`11` lines (`231 ch`)** stack trace | **`rich`** | **`980 px`** | `978 px` (`ΔR = 0 px`) | **`0 px`** | Wide Java/Cucumber stack trace breathes naturally; `No wrap` switches `scrollW: 817 → 1606 px` with `.has-overflow-x` right-edge fade mask; `Copy logs` confirms `Copied`! |
| **`qi-fte-poc` `#4283 / #52007` in `Expand`** | `1` entry · `1` line (`97 ch`) | `expand` | full 2-col (`1390 px`) | **`min-height: 280 px`** slab | n/a | Minor polish gap (**`DEF-S2-008`**, `P3`): tall empty black box for a 1-line assertion ([`s2_qifte_expand_1440.png`](./screenshots/s2_qifte_expand_1440.png)), vs. crisp fill on 11-line stack trace ([`s2_stress_expand_logs_1440.png`](./screenshots/s2_stress_expand_logs_1440.png)). |

**`UX-POLISH-01` Verdict (`0.6.0-rc2`):** **PASS (`RESOLVED` — incl. `Expand` short-log height `DEF-S2-008` `VERIFIED_FIXED`!)** — Split View `compact` (`800 px`) vs `rich` (`980 px`) eliminates the sparse wide look across `1440`/`1728`/`1920` with `0 px` outer divider drift, zero-log renders a `42 px` slim placeholder, and in `0.6.0-rc2` `Expand` mode's 1-line log shrunk from `280 px → 88 px` (`124 px` card height) with symmetric `6 px` ribbon dot spacing ([`rc2_expand_shortlog_1440.png`](./screenshots/rc2_expand_shortlog_1440.png)).

---

## 4. Exploratory Cognitive Walkthrough (Realistic Tester Tasks)

1. **First impression & attention economy (`1280`–`1920` Browse):** The 3-band `111 px` fixed command header anchors the eye immediately (`Scenario name` input → `Search` → `Status / Window / Launch / Case` pill bar + single-line chip tray). Putting `Status` + `Defect` (always 1 line!) and `Executed` right beside `Scenario` (`557–815 px` delta) makes triaging 50 real `qi-fte-poc` failures feel fast and quiet ([`s2_qifte_browse_1440.png`](./screenshots/s2_qifte_browse_1440.png)).
2. **Facet discovery & boolean authoring (`s2_facets_popover_1440.png`, `s2_qifte_or_chips_1440.png`):** Launch (`10` sample keys, `pf.env:` → `sit/stress/uat`) and Case (`5` sample keys: `component:`, `instrument_type:`, `layer:`, `pf.env:`, `priority:`) are unmistakably separated (`L` cobalt vs `C` plum) with `"Sample keys · no counts"`. The compound Launch `OR` chip (`L pf.env: sit × OR uat ×`) + single-branch undo (`sit ↺`) makes cross-environment querying effortless. *Friction point:* selecting two statuses (`Passed` + `Failed`) breaks that mental model by rendering `AND` between them (`DEF-S2-004`).
3. **Deep multi-page investigation on `qi-fte-poc` Page 3 (`s2_qifte_split_p3_1440.png`):** Flipping `P1 → P2 → P3` uses real opaque cursors (`cursor=s1.*`, zero `launchIds` sent), and `← Previous` / revisiting `Next →` are instantaneous from client cache (`0` extra requests). Opening 3 consecutive details via title button, safe Browse row `dblclick` (cleared selection `""`; `.fte-selectable` & `RP ↗` blocked!), and full-card Split single-click feels remarkably natural. Returning from Split restores **all 6 items** (`applied`, uncommitted `"uncommitted_draft_token"`, `sort`/`pageSize=50`, `Page 3`, `scrollTop=210` **`Δ 0 px`**, exact focus `fte-row-link-4283-51914`, `0` re-search).
4. **Disambiguating identical `TC-DUP-001` runs (`s2_qifte_siblings_div09_1440.png`):** Switching to `Test Case ID` mode shows the crisp `Exact · case-sensitive` indicator, purple `2× ID` badges on all 50 duplicate rows, bold differentiating borders in Browse, and inside `#4299 / #53561` the honest amber panel: `2 ROWS SHARE THIS TESTCASEID IN LAUNCH #4299 (THIS PAGE)` with live `View` jump to `#53557` and `"On this page only — full-launch duplicate check omitted in fast preview."`
5. **Reading extreme stress data (`s2_stress_longnames_1440.png`, `s2_stress_expand_logs_1440.png`):** Real `346`-char unbreakable identifier `SPAN_HKCC_HSI_HSCEI_20261231_...` and `36` `mixed-cjk` scenarios wrap gracefully (`overflow-wrap: anywhere`, `0 px` horizontal overflow). Reading real `11`-line (`231 ch`) logs with `No wrap` + right-edge fade mask works cleanly — *until a UTC+8 tester compares `4 Dec, 19:35` in the header against `[ERROR] 11:35:19` right below (`DEF-S2-005`)!*
6. **Unconfigured / observed projects (`s2_clearing_pathd_1440.png`, `s2_nick_observed_1440.png`):** `clearing` (`18/57`) correctly highlights warm amber `[Bounded]` (`6.11:1` Light / `7.54:1` Dark AAA) and Path D disclosure banner. Smart `HYB-03` sibling diffing shows `pf.business_date` / `pf.build` across repeated `sim-ncd-settlement-uat-16` runs and `pf.env:preprod` / `pf.cycle:EOD-BATCH` / `pf.env:sit` on unique rows. `nick_personal` has zero clearing jargon in chrome. *Minor friction:* amber warning banner still says `"only the newest 13 of 13"` / `"4 of 4"` above a green `[Exact]` badge (`DEF-S2-007`).
7. **Working inside ReportPortal (`s2_rp_embedded_iframe_1280.png`, `s2_rp_embedded_split_1280.png`):** Inside RP `5.15.6` (`56 px` left rail, `1224×720` iframe), visual framing and keyboard shortcuts (`Shift+Enter`, `Alt+Shift+F`, `Esc`) feel truly native — which makes hitting the **completely dead `Search` button & `Enter` key (`DEF-S2-001`)** a jarring dead-end for every embedded user!
8. **Error resilience & bilingual Dark Mode (`s2_mismatch_banner_fault_1440.png`, `s2_mismatch_dark_fault_1440.png`, `s2_dark_zhTW_split_1440.png`):** Consecutive unavailable stepping (`403` + `404`, fault-injected) keeps Row 2 in a dashed frame while highlighting & scrolling Rows 2, 3, and 4 into view simultaneously with AAA `REQUESTED` (`8.40:1` Light / `7.89:1` Dark) and instant `Skip to next available →` jump to Row 5 (`#53747`). `403 project_forbidden` immediately wipes all rows, closes the modal, and removes `pj-open-cross-search-btn` *(optional UX hint: show a brief non-sensitive toast so the modal doesn't disappear silently)*. Project switch `qi-fte-poc → clearing` closes & wipes all stale rows, draft, and detail cleanly.

---

## 5. Existing Dashboard Regression & Flag-Off Zero-UI Matrix

| Project | Flag State | Surface Tested | `docOverflow` | Entry UI | Local `/` Filter | Context Invariance | Console / Page / HTTP ≥400 | Result |
|---|---|---|---:|---|---|---|---|---:|
| **`risk`** | **DISABLED** *(allowlist off)* | `Overview`, `Failures` | `0 px` | `0` btn, `0` popover, `0` `Shift+Enter`, `0` `Alt+Shift+F`, `0` zero-match CTA, **`0` lazy chunks**, `0` `/executions/` | `/` focuses `#pj-global-search`, `5 → 1` row | Identical to `v0.5.7` | `0 / 0 / 0` | **PASS** |
| **`trading`** | **DISABLED** *(allowlist off)* | `Overview` | `0 px` | `0` `pj-open-cross-search-btn` | Preserved | Identical to `v0.5.7` | `0 / 0 / 0` | **PASS** |
| **`clearing`** | **ENABLED** *(Path D)* | `Overview`, `Failures`, `Compare`, `Stability & Timing` | `0 px` *(4/4)* | Option 2 btn visible (`4/4` tabs); `0` harness | `/` types `"settlement"` (prefills modal on open, kept intact on close) | **100% identical** JSON after searching + opening non-anchor `#4201/#42060` + closing | `0 / 0 / 0` | **PASS** |
| **`qi-ui-stress-validation`** | **ENABLED** *(Path D)* | `Overview`, `Failures` | `0 px` *(2/2)* | Option 2 btn visible | Preserved | Intact | `0 / 0 / 0` | **PASS** |

*Evidence:* [`s2_risk_flag_off_1440.png`](./screenshots/s2_risk_flag_off_1440.png) shows `#pj-global-search` focused on `risk` with zero cross-launch button or popover; only `/portfolio/assets/index-B3TVqF76.js` and `index-BbkHUE4i.css` loaded (lazy search chunk fetched *only* when opening the modal on an enabled project).

---

## 6. Canonical Mapping to `TC-UX-001..019` (`rc1: 14/19 → rc2: 19 / 19 PASS`)

| Case ID | Priority | Title (Abbreviated) | Mode | `rc1` | **`rc2`** | Key Live Evidence / Audit Trail |
|---|---|---|---|---:|---:|---|
| **`TC-UX-001`** | P0 | Viewport geometry & visible rows (`4` VPs + `125%` zoom) | Live | PASS | **PASS** | `7/7` clean (`0/0` ovf, `0` Status wraps, `28/28` popovers unclipped, header `111 px`, `9+1 / 14+1 / 18+1 / 18+1` rows) |
| **`TC-UX-002`** | P0 | `#pj-global-search` Option 2 entry & `/` local filter preservation | Live | PASS | **PASS** | All `5` entry paths open modal + restore focus; flag-off `risk` (`rc2` re-verified `0` UI / `0` lazy chunks); `/` preserved |
| **`TC-UX-003`** | P0 | Launch vs Case tag non-color distinction (WCAG 1.4.1) | Live | PASS | **PASS** | Cobalt `L`/`运`/`運` vs plum `C`/`用` badges + separated rows (`0` mixed) + separated facets (`10L` / `5C`, `0` counts) |
| **`TC-UX-004`** | P0 | Draft vs Applied diff states & ZERO queries while editing | Live | PASS | **PASS** | `0` search requests fired during multi-facet edits; dashed pending chips; `sit ↺` / `Passed ↺` / `TI ↺` undo; `Discard` = `0` reqs |
| **`TC-UX-005`** | P0 | Flagship flow: combined tags → P3 → 3 details → 6-pt return | Live | FAIL | **PASS** | **`rc2` fixed `DEF-S2-001` (`P0`) & `DEF-S2-005` (`P2`)!** Embedded RP iframe executes `Enter` (`50` rows) & `Search` click (`50` rows) w/ `0` sandbox errors (`rc2_rp_iframe_search_1280.png`). Standalone `50L` P1→P3 opaque cursor, cached `← Previous`/`Next →` (`0` hits), `6/6` return exact (`Δ 0 px`, `fte-row-link-4289-52411`, `rc2_draft_keep`). |
| **`TC-UX-006`** | P0 | Domain neutrality across distinct project tag shapes | Live | PASS | **PASS** | `clearing`, `qi-fte-poc`, `qi-ui-stress-validation`, `nick_personal` (`0` clearing jargon in chrome) |
| **`TC-UX-007`** | P0 | Underlying Dashboard context 100% preserved after inspection | Live | PASS | **PASS** | `clearing` `before === after` identical (`rc1` & `rc2` re-verified, `"settlement"` intact) |
| **`TC-UX-008`** | P1 | Long unbreakable & CJK wrapping, empty/no-results, slow-query Cancel | Live + *fault-inj* | FAIL | **PASS** | **`rc2` fixed `DEF-S2-002` (`P1`)!** Header `Cancel` stays strictly `1 → 1` req on empty (`"Search cancelled."`) & non-empty (`50` rows kept, `"Search cancelled. Previous results remain visible."`). `346`-ch unbreakable & `36` `mixed-cjk` wrap `0/0` ovf. |
| **`TC-UX-009`** | P0 | Keyboard-only workflow, focus trap, `Alt+ArrowLeft` & layered `Esc` | Live | FAIL | **PASS** | **`rc2` fixed `DEF-S2-001` (`P0`)!** `Enter` inside embedded RP sandboxed iframe submits live search (`200 OK`, `50` rows); `Shift+Enter`, `Alt+Shift+F`, `Esc`, `Alt+ArrowLeft`, focus trap, `.pj-root` `inert` all PASS. |
| **`TC-UX-010`** | P1 | Historical & Dashboard-excluded launch rows + cohort banner | Live | PASS | **PASS** | Live `Ad-hoc` `#4299` & live `includeInterrupted=true` `INTERRUPTED` `#4300` display accurate `fte-excl-notice` banners |
| **`TC-UX-011`** | P0 | Row-level 404/403, i18n (`en`/`zh-CN`/`zh-TW`), Light/Dark & density | Live + *fault-inj UI verified* | PASS | **PASS** | `12/12` combos + `rc2` `en`/`zh-CN`/`zh-TW` spot-check (`0` raw keys/`0` broken ICU); `44/44` Light & `43/43` Dark AA/AAA; `DEF-S2-007` copy fixed (`"Retry available in 2s."` empty vs preserved non-empty) |
| **`TC-UX-012`** | P0 | Container-aware adaptive Split ↔ Overlay & Expand (`ResizeObserver`) | Live | PASS | **PASS** | `7/7` VPs + live RP iframe (`1179px` / `1173px → split`) + simulated `1080×720` (`1040px → overlay`) + `40 px` hysteresis (`0` reqs, `Δ 0 px`) |
| **`TC-UX-013`** | P1 | Generic differentiating attribute prioritization (`HYB-03`) | Live | PASS | **PASS** | `2L+2C` (`≥1220 px`) / `1L+1C` (`<1220 px`), `0` mixed lines, smart sibling diffs on `clearing` & `TC-DUP-001` |
| **`TC-UX-014`** | P1 | Bounded single-line chip tray & `+N more` overflow popover | Live | PASS | **PASS** | `Band 3 = 34 px`, `+4 more ▾` popover opens, stop-on-first-overflow (`anyVisAfterHidden: false`), `0` trailing orphan `AND` |
| **`TC-UX-015`** | P1 | Rapid Split stepping (`J`/`K`, `Alt+↑/↓`), Expand 2-col & Wrap toggle | Live | PASS | **PASS** | `J/J/J/K` race-free `#52050`, 11-line log `No wrap` + right fade + `Copied`; **`rc2` also fixed `DEF-S2-005` (`P2`) local log TS (`00:03:07` / `19:35:19` + ISO UTC `title`) & `DEF-S2-008` (`P3`) Expand `88 px` short log!** |
| **`TC-UX-016`** | P0 | Page-local sibling honesty (`DIV-09`) & summary coverage badges (`DIV-18`) | Live | FAIL | **PASS** | **`rc2` fixed `DEF-S2-003` (`P2`) & `DEF-S2-006` (`P3`)!** 0-match displays `"0 matches in newest 50 of 539 launches — older launches not searched"` + `[50 / 539 launches]` (`6.11:1`) + capped body; Browse `[Bounded]` single badge; Split `upper_bound` compact `[50/336]` w/ `0` ellipsis; live `DIV-09` PASS. |
| **`TC-UX-017`** | P1 | Column order, single-line Status+Defect & safe `dblclick` (`FINAL-01/02/03`) | Live | PASS | **PASS** | Exact 6-col order; `startTime_desc` sole enabled (`1/6`); `0` wraps; safe Browse `dblclick` (`selection=""`, `.fte-selectable`/`RP ↗` guarded); full-card Split click |
| **`TC-UX-018`** | P1 | Compound `OR` chips vs cross-key `AND` separators (`FINAL-06`) | Live | FAIL | **PASS** | **`rc2` fixed `DEF-S2-004` (`P2`)!** Unified `Status: Passed × OR Failed ×` + `L pf.env: sit × OR uat ×` + `C Defect: TI × OR PB ×` (`AND` strictly between dimensions); single-branch `×` undo; **9/9 Light & 9/9 Dark AA/AAA contrast**; `zh-CN`/`zh-TW` `或` localized! |
| **`TC-UX-019`** | P0 | Target-Mismatch Banner, retained frame & consecutive skip (`FINAL-07`) | *fault-inj UI verified* | PASS | **PASS** | Consecutive `403` + `404`: `REQUESTED` `8.40:1` Light / `7.89:1` Dark AAA, `STILL SHOWING` `6.66:1` / `9.72:1`, dashed retained frame, Rows `2+3+4` visible, `Skip →` Row 5 (`#53747`), `0` wipe |

---

## 7. Stage 2 Defect Audit Trail (`0.6.0-rc1 → 0.6.0-rc2`: `8 / 8 VERIFIED_FIXED`)

| ID | Sev | Area / TC | `rc1` Original Finding (Rev 25) | **`rc2` Status** | **`rc2` Live Chrome Verification Evidence & Screenshot (Rev 26)** |
|---|---|---|---|---:|---|
| **`DEF-S2-001`** | **P0** *(Blocker)* | Embedded RP Host · `TC-UX-005`, `009` | `<form>` + `type="submit"` (`ExecutionSearchModal.tsx:2525,2599`) blocked inside RP `<iframe sandbox="allow-same-origin allow-scripts allow-popups">` (`missing allow-forms`); `Enter` & `Search` silent dead (`s2_rp_embedded_iframe_1280.png`). | **`VERIFIED_FIXED`** | Confirmed RP iframe still has **no `allow-forms`**. Modal renders **`0` `<form>`**, **`0` `[type="submit"]`**, `1` `[role="search"]`, `searchBtnType="button"`. **`Enter`** (`"circuit"`) → `200 OK`, **`50` rows**; **`Search` click** (`"novation"`) → `200 OK`, **`50` rows** (`maxCap: 50`); **`0` `Blocked form submission` console errors**; `Esc` + `Shift+Enter` pass. Shot: [`rc2_rp_iframe_search_1280.png`](./screenshots/rc2_rp_iframe_search_1280.png). |
| **`DEF-S2-002`** | **P1** *(High)* | Slow-Query Cancel / `c=1` · `TC-UX-008` | Clicking header `fte-cancel-btn` inside `<form>` recycled `<button>` node (no `key`), mutating `type="button"→"submit"` during click and immediately firing duplicate `/executions/search` (`searchReqs: 1 → 2`). | **`VERIFIED_FIXED`** | Route-held client abort check: **(a) Empty state:** `reqs 1 → 1`, `cancelBtnCount=0`, `loadingBar=false`, concise banner **`"Search cancelled."`** (no misleading prev text); **(b) Non-empty (50 rows):** `reqs 1 → 1`, `cancelBtnCount=0`, `loadingBar=false`, **`50/50` rows preserved**, banner **`"Search cancelled. Previous results remain visible."`**. |
| **`DEF-S2-003`** | **P2** *(Medium)* | Coverage Honesty · `TC-UX-016` | Capped Strategy A+ `0`-match displayed `0 · 200 launches` with `showCompanionCap: false`, hiding `136–308` unscanned launches (`s2_def_0match_cap_hidden_1440.png`). | **`VERIFIED_FIXED`** | `zzznomatch999` (`FAILED`, `90d`, `50/539`): summary **`"0 matches in newest 50 of 539 launches — older launches not searched"`** + amber **`[50 / 539 launches]`** (`6.11:1` AA) + explicit empty-state explanation. Localized cleanly in `zh-CN` (`在最新 50 / 539 次运行中 0 匹配 — 更早运行未搜索`) & `zh-TW` (`0 符合 — 較早運行未搜尋`). Shot: [`rc2_0match_cap_1440.png`](./screenshots/rc2_0match_cap_1440.png). |
| **`DEF-S2-004`** | **P2** *(Medium)* | Boolean Mental Model · `TC-UX-018` | Multi-selected `Status` rendered `[Passed ×] AND [Failed ×]` (`searchLogic.ts:1348` only grouped `lattr`, leaving `status`/`issueType` joined by `AND`; `s2_nick_observed_1440.png`). | **`VERIFIED_FIXED`** | Band 3 renders **3 distinct unified `OR` chips**: **`Status: Passed × OR Failed ×`** · **`L pf.env: sit × OR uat ×`** · **`C Defect: TI × OR PB ×`** with `AND` strictly between dimensions (`0` `Passed AND Failed`, `0` `TI AND PB`). Single-branch `×` removes only 1 value (`Passed ↺` / `TI ↺`). Contrast: **9/9 Light** (`6.38–9.64:1`) & **9/9 Dark** (`6.70–15.27:1`) AA/AAA! CJK: `状态: 通过 × 或 失败 ×` / `狀態: 通過 × 或 失敗 ×`. Shot: [`rc2_or_status_defect_1440.png`](./screenshots/rc2_or_status_defect_1440.png). |
| **`DEF-S2-005`** | **P2** *(Medium)* | Log Timezone · `TC-UX-005`, `015` | `lg.time.slice(11, 19)` displayed raw UTC `16:03:07` directly beneath local `5 Dec, 00:03` (`8 h` skew in `UTC+8`; `s2_qifte_split_1280.png`). | **`VERIFIED_FIXED`** | Both `qi-fte-poc #53837` (**`[ERROR] 00:03:07`**, `title="2026-12-04T16:03:07.861Z"`, matches `5 Dec, 00:03`) and `stress #51746` (**`[ERROR] 19:35:19`**, `title="2026-12-04T11:35:19.140Z"`, matches `4 Dec, 19:35`) render exact viewer-local `HH:mm:ss` with full ISO-8601 UTC tooltip! Shot: [`rc2_local_log_ts_1440.png`](./screenshots/rc2_local_log_ts_1440.png). |
| **`DEF-S2-006`** | **P3** *(Low)* | Visual Economy · `TC-UX-016` | Browse `exact_within_bounds` duplicated `200/508 launches [200 / 508 launches]`; Split `upper_bound` hid cap pill (`s2_qifte_browse_1440.png`). | **`VERIFIED_FIXED`** | Browse `exact_within_bounds` renders single **`1–50 of 500 · 50/539 launches [Bounded]`** (no duplicate ratio). Split `upper_bound` renders **`1–50 of ≤500 [Verifying] [50/336]`** (`ellipsized: false`, `clipped: false`). Shots: [`rc2_rp_iframe_search_1280.png`](./screenshots/rc2_rp_iframe_search_1280.png), [`rc2_split_upper_cap_1440.png`](./screenshots/rc2_split_upper_cap_1440.png). |
| **`DEF-S2-007`** | **P3** *(Low)* | Micro-Copy & Tone · `TC-UX-011` | `en.json:1189` `"Retrying available"` + unconditional `"previous results are preserved"` on empty screen (`s2_def_429_empty_copy_1440.png`); uncapped Path D amber warning `"only the newest 4 of 4"` / `13 of 13`. | **`VERIFIED_FIXED`** | `429` empty: **`"Search service is busy. Retry available in 2s."`** → **`"Search service wait elapsed. You can retry your search now."`** (no `"Retrying"`, no prev-results claim). `429` non-empty: appends `"— previous results are preserved."` w/ `50/50` rows kept. Uncapped Path D: calm `fte-notice--info` **`"All 13 completed launches searched (quick scope, max 18)."`** (`nick_personal`) & **`"All 4 completed launches searched..."`** (`stress`). Shots: [`rc2_429_empty_1440.png`](./screenshots/rc2_429_empty_1440.png), [`rc2_nick_uncapped_1440.png`](./screenshots/rc2_nick_uncapped_1440.png). |
| **`DEF-S2-008`** | **P3** *(Low)* | `UX-POLISH-01` Expand & Ribbon | `Expand` forced `min-height: 280px` empty dark slab on 1-line errors (`s2_qifte_expand_1440.png`); double gap before `· Single attempt`. | **`VERIFIED_FIXED`** | `Expand` on 1-line error shrunk **`280 px → 88 px`** (`logBodyMinH="88px"`, `logCardH=124px`); `Duration 4.7s · Single attempt` shows crisp symmetric **`6 px`** spacing. Shot: [`rc2_expand_shortlog_1440.png`](./screenshots/rc2_expand_shortlog_1440.png). |

---

## 8. WCAG AA Contrast & Accessibility Verification Summary

- **Dialog Semantics & Focus Management:** `role="dialog"`, `aria-modal="true"`, `aria-labelledby="fte-dialog-title"` (`#fte-dialog-title` present). While open, `.pj-root` carries **`inert`** + **`aria-hidden="true"`**; both removed cleanly on close.
- **Focus Trap:** `76` focusable elements inside Split dialog; `Tab` from last (`A`) wraps to first (`fte-context-strip`); `Shift+Tab` wraps back to last (`insideDialog: true` both directions). Closing via `Esc` restores focus to exact trigger (`pj-open-cross-search-btn`).
- **Live Computed Contrast (composited over ancestor alpha backgrounds):**
  - **Light Mode:** **`44 / 44` PASS** *(rc1: 30 modal/browse + 3 mismatch + `clearing` `[Bounded]` `6.11:1`; rc2: +9 compound `OR` chip checks `6.38–9.64:1` + 0-match `[50 / 539 launches]` `6.11:1`)*. Lowest: `.fte-item-id` (`#5f7185` / `#fff`) = **`5.02:1` AA**.
  - **Dark Mode:** **`43 / 43` PASS** *(rc1: 30 modal/browse + `clearing` `[Bounded]` `7.54:1` AAA + 3 mismatch; rc2: +9 compound `OR` chip checks `6.70–15.27:1`)*. Lowest: `.fte-item-id` (`#7c91a8` / `#111822`) = **`5.50:1` AA**; `REQUESTED` (`#fff` / `#9b241c`) = **`7.89:1` AAA**.

---

## 9. Captured & Visually Inspected Screenshot Index (`33 / 33`)

- **Flag-off:** [`s2_risk_flag_off_1440.png`](./screenshots/s2_risk_flag_off_1440.png)
- **`qi-fte-poc` Browse & Chips:** [`s2_qifte_browse_1280.png`](./screenshots/s2_qifte_browse_1280.png) · [`s2_qifte_browse_1440.png`](./screenshots/s2_qifte_browse_1440.png) · [`s2_qifte_browse_1920.png`](./screenshots/s2_qifte_browse_1920.png) · [`s2_qifte_or_chips_1440.png`](./screenshots/s2_qifte_or_chips_1440.png) · [`s2_facets_popover_1440.png`](./screenshots/s2_facets_popover_1440.png)
- **`qi-fte-poc` Split, Expand, Siblings & `UX-POLISH-01`:** [`s2_qifte_split_1280.png`](./screenshots/s2_qifte_split_1280.png) · [`s2_qifte_split_p3_1440.png`](./screenshots/s2_qifte_split_p3_1440.png) · [`s2_qifte_split_1920.png`](./screenshots/s2_qifte_split_1920.png) · [`s2_qifte_expand_1440.png`](./screenshots/s2_qifte_expand_1440.png) · [`s2_qifte_siblings_div09_1440.png`](./screenshots/s2_qifte_siblings_div09_1440.png) · [`s2_qifte_compact_vs_rich_1920.png`](./screenshots/s2_qifte_compact_vs_rich_1920.png)
- **Multi-Project & Stress:** [`s2_clearing_pathd_1440.png`](./screenshots/s2_clearing_pathd_1440.png) · [`s2_stress_longnames_1440.png`](./screenshots/s2_stress_longnames_1440.png) · [`s2_stress_expand_logs_1440.png`](./screenshots/s2_stress_expand_logs_1440.png) · [`s2_nick_observed_1440.png`](./screenshots/s2_nick_observed_1440.png)
- **Locales, Dark Mode & 125% Zoom:** [`s2_zhCN_browse_1440.png`](./screenshots/s2_zhCN_browse_1440.png) · [`s2_dark_zhTW_split_1440.png`](./screenshots/s2_dark_zhTW_split_1440.png) · [`s2_zoom125_1152x720_overlay.png`](./screenshots/s2_zoom125_1152x720_overlay.png)
- **Fault-Injected Error Resilience:** [`s2_mismatch_banner_fault_1440.png`](./screenshots/s2_mismatch_banner_fault_1440.png) · [`s2_mismatch_dark_fault_1440.png`](./screenshots/s2_mismatch_dark_fault_1440.png)
- **Live Embedded RP Iframe & `rc1` Defect Captures:** [`s2_rp_embedded_iframe_1280.png`](./screenshots/s2_rp_embedded_iframe_1280.png) · [`s2_rp_embedded_split_1280.png`](./screenshots/s2_rp_embedded_split_1280.png) · [`s2_def_0match_cap_hidden_1440.png`](./screenshots/s2_def_0match_cap_hidden_1440.png) · [`s2_def_429_empty_copy_1440.png`](./screenshots/s2_def_429_empty_copy_1440.png)
- **`0.6.0-rc2` Fix Re-Verification Captures (`8 / 8` inspected via `read_file`):** [`rc2_rp_iframe_search_1280.png`](./screenshots/rc2_rp_iframe_search_1280.png) · [`rc2_0match_cap_1440.png`](./screenshots/rc2_0match_cap_1440.png) · [`rc2_or_status_defect_1440.png`](./screenshots/rc2_or_status_defect_1440.png) · [`rc2_local_log_ts_1440.png`](./screenshots/rc2_local_log_ts_1440.png) · [`rc2_expand_shortlog_1440.png`](./screenshots/rc2_expand_shortlog_1440.png) · [`rc2_nick_uncapped_1440.png`](./screenshots/rc2_nick_uncapped_1440.png) · [`rc2_429_empty_1440.png`](./screenshots/rc2_429_empty_1440.png) · [`rc2_split_upper_cap_1440.png`](./screenshots/rc2_split_upper_cap_1440.png)

*(Artifacts: [`verify_live_stage2.mjs`](./verify_live_stage2.mjs) [rc1], [`verify_live_stage2_rc2.mjs`](./verify_live_stage2_rc2.mjs) [rc2], [`metrics-stage2.json`](./metrics-stage2.json) [combined rc1 + `rc2Reverification`], [`metrics-stage2-rc2.json`](./metrics-stage2-rc2.json) [raw rc2].)*

---

## 10. Updated Verdict & Gate Recommendation (`0.6.0-rc2`)

**Verdict: `PASS` — Ready for Stop Point 2 Human Acceptance Review *(UX Gate Cleared; `0` Open UX Defects)*.**

- All **`8 / 8` Stage 2 defects (`DEF-S2-001..008`)** — including `P0` embedded ReportPortal sandboxed iframe form block and `P1` header `Cancel` duplicate search submit — are **`VERIFIED_FIXED`** in live staging **`rp-portfolio:0.6.0-rc2`** (Helm Rev `26`, `search.maxLaunches=50`) using real Google Chrome `158.0.8127.108`.
- **`19 / 19` `TC-UX-*` PASS** (`0 FAIL`, `0 BLOCKED`, `0 NOT_RUN`), **`44/44` Light & `43/43` Dark WCAG AA/AAA contrast PASS**, **`UX-POLISH-01` PASS** (both Split & Expand!), zero prototype harness, zero flag-off UI leakage, zero dashboard regressions, and **`33 / 33` screenshots inspected**.
- **Governance Note:** UX gate approval does **NOT** authorize Controlled Pilot or Production Rollout. **Stop Point 2 remains OPEN** pending explicit initiating-user confirmation alongside independent QA staging gates (`TC-STG-001..006`).

---

## 11. `0.6.0-rc3` Stage 2.1 Addendum — `estimated_item_budget_exceeded` Coverage Communication (`PASS`)

> **Scope:** Laser-focused Stage 2.1 live Chrome `158.0.8127.108` check on **`rp-portfolio:0.6.0-rc3`** (`sha256:d6eb7d4b84229eb0dd4267695dd99cf04733744051b876739acaeda7375dd708`, Helm Rev `54`, pod `rp-portfolio-6c7f4bf6fd-sdqdm`, `searchMaxLaunches=50`, `searchMaxEstimatedItems=8000`) covering **only** the new item-budget coverage communication (`rc2`'s `19/19` `TC-UX-*` baseline remains intact).  
> **Artifacts:** [`verify_live_stage2_rc3.mjs`](./verify_live_stage2_rc3.mjs) · [`metrics-stage2-rc3.json`](./metrics-stage2-rc3.json) · `3 / 3` visually inspected PNGs (`rc3_*.png`).

| Check | Target | Measured Live Result (`0.6.0-rc3`) | Outcome |
|---|---|---|---:|
| **Dense Trim & Banner (`en-GB` Light)** | `qi-fte-dense-poc` (`10 × 1,600 = 16,000`, `FAILED`, `90d`) | Backend trimmed `10 → 5` launches (`itemBudgetTrimmedCount: 5`, `estimatedCoveredItems: 8000 / 8000`, `truncationReasons: ["estimated_item_budget_exceeded"]`). Calm `29 px` `fte-notice--info` (`[data-testid="fte-item-budget-banner"]`): *"Searched the newest 5 of 10 matching launches to stay within the ~8,000 execution safety budget. Narrow the time window, launch name, or Launch tags to reach older launches."* Amber `[Bounded]` tooltip uses item-budget copy (`~8,000` safety budget; `0` raw keys, `0` backend jargon). `0/0` overflow at `1440×900` & `1280×720`. Shot: [`rc3_dense_item_budget_1440.png`](./screenshots/rc3_dense_item_budget_1440.png). | **PASS** |
| **Dense `0`-Match Honesty** | `qi-fte-dense-poc` (`zzznomatch999`, `FAILED`, `90d`) | Renders **`fte-item-budget-banner`** + summary **`"0 matches in newest 5 of 10 launches — older launches not searched"`** + amber **`[5 / 10 launches]`** (item-budget tooltip) + capped empty-state explanation. Never hides the 5 trimmed dense launches. Shot: [`rc3_dense_0match_budget_1440.png`](./screenshots/rc3_dense_0match_budget_1440.png). | **PASS** |
| **Dense Detail & Return** | `qi-fte-dense-poc` `#13980 / #339278` (`mode=search_preview`) | HTTP `200`, `data-evidence-density="rich"`, `maxMeasureW=819 px` (`1440×900` Split), `fte-item-budget-banner` preserved, `← Back to search results` restores Browse cleanly, `0` console/page errors. | **PASS** |
| **Locales (`zh-CN` & `zh-TW`/`zh-HK`)** | `qi-fte-dense-poc` (`1440×900` & `1280×720`, Light & Dark) | `zh-CN`: *"为控制在约 8,000 条测试执行的安全预算内，本次仅搜索了 10 次匹配运行中最新的 5 次…"* (`有界`); `zh-TW` (`zh-HK` register): *"為控制在約 8,000 條測試執行的安全預算內，是次僅搜尋了 10 次符合運行中最新的 5 次…"* (`有界`). `0` raw keys, `0` broken ICU, `0` jargon, `0/0` overflow. Shot: [`rc3_dense_item_budget_dark_zhTW_1440.png`](./screenshots/rc3_dense_item_budget_dark_zhTW_1440.png). | **PASS** |
| **WCAG AA/AAA Contrast** | `fte-item-budget-banner` & `[Bounded]` / `[5 / 10 launches]` | **Light:** banner **`14.16:1` (AAA)** (`rgb(22,35,51)` / `rgb(239,242,245)`), amber badge **`6.11:1` (AA)**. **Dark:** banner **`12.55:1` (AAA)** (`rgb(232,238,245)` / `rgb(30,41,56)`), amber badge **`7.54:1` (AAA)**. | **PASS** |
| **Normal Project Non-Trigger** | `qi-fte-poc` (`50 × 80 = 4,000 <= 8,000`, `FAILED`, `90d`) | `truncationReasons: ["launch_cap_exceeded"]`, `itemBudgetTrimmedCount: 0`, `estimatedCoveredItems: 4000 / 8000`; **`fte-item-budget-banner` count = `0`** in DOM; `[Bounded]` retains launch-cap tooltip (`50 of 539`). `0` console/page errors. | **PASS** |

**`rc3` Addendum Verdict:** **`PASS` (`0` new defects; `0` open UX defects across `rc2 + rc3`; `36 / 36` total screenshots inspected).** Stop Point 2 remains OPEN pending explicit initiating-user confirmation.
