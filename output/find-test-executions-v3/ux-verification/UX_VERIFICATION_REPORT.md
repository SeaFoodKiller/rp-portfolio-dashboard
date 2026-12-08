# Independent UX Verification Report — Find Test Executions (V3.0 → V3.1 Audit Trail)

> **Stage:** Stage 1 — Stop Point 1 (Pre-Implementation Offline Prototype Audit — **V3.1 Post-Audit Re-Verification Complete**)  
> **Role:** Independent UX Verification Agent *(strictly independent from UI/UX Designer Agent)*  
> **Date:** 2026-12-05 (`V3.0` initial audit: `21:55` · `V3.1` remediation re-verification: `22:41`)  
> **Scope Audited:** `output/find-test-executions-v3/prototype/` (`index.html`, Option A, Option B, Option C, `shared-*.js/css`)  
> **Prototype / Contract / Production Files Modified by UX Verification Agent:** **ZERO** *(all files written exclusively inside `output/find-test-executions-v3/ux-verification/`)*  
> **Human Acceptance Status:** **PENDING** — automated & agent verification **cannot** replace explicit sign-off by the initiating user.  
> **Updated Independent Gate Verdict:** **PASS — READY FOR HUMAN ACCEPTANCE REVIEW** *(upgraded from V3.0 `CONDITIONAL PASS`: **12 / 12** V3.0 defects **`VERIFIED_FIXED`** including the `P0` Option C blocker and all 4 `P1`s; **`0` open `P0`/`P1`/`P2` defects**; `2` optional cosmetic `P3` polish notes logged as `DEF-UX-013` and `DEF-UX-014`).*

---

## 1. Environment, Browser, Zoom Methodology & Transparent V3.1 Contract Notes

| Item | V3.0 Initial Audit | V3.1 Re-Verification |
|---|---|---|
| **OS / Host** | macOS (`darwin`) | macOS (`darwin`) |
| **Node.js / Engine** | `v22.14.0` · `playwright-core` | `v22.14.0` · `playwright-core` |
| **Real Browser Binary** | Google Chrome **`158.0.8127.108`** (headless) | Google Chrome **`158.0.8127.108`** (headless) |
| **HTTP Server** | Ephemeral `127.0.0.1:0` (`no-store`), closed in `finally` | Ephemeral `127.0.0.1:0` (`no-store`), closed in `finally` |
| **Local HTTP Requests Served** | `1,036` | **`1,240`** *(in [`metrics.json`](./metrics.json))* |
| **External Network Requests** | **`0`** | **`0`** |
| **Failed Network Requests / App HTTP ≥ 400** | **`0`** / **`0`** | **`0`** / **`0`** |
| **Console Errors / Uncaught `pageerror`** | `1` (`/favicon.ico` 404) / `0` | **`0`** / **`0`** *(fixed by `DEF-UX-012f`)* |
| **Reproducible Script** | `verify_v3.mjs` (V3.0) | [`verify_v3.mjs`](./verify_v3.mjs) (V3.1 — re-run via `node /Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/ux-verification/verify_v3.mjs`) |
| **Raw Metrics / Fresh Screenshots** | `metrics.json` · 36 PNGs | [`metrics.json`](./metrics.json) · **35 freshly verified V3.1 PNGs** in [`screenshots/`](./screenshots/) |

### Intentional V3.1 DOM & Contract Updates Accounted for in `verify_v3.mjs`
1. **Option C Launch tags pill renamed (`DEF-UX-001`):** `data-testid="fte-filter-toggle"` → **`data-testid="fte-pill-lattr"`** (aligning with `fte-pill-status`, `fte-pill-window`, `fte-pill-iattr`).
2. **Collapsed simulator restore pill relocated (`DEF-UX-005`):** `[data-testid="proto-harness-restore"]` moved inline inside `.fte-ctx-strip` (Options A & B) and `.optc-head-right` (Option C) when search is open, and bottom-left (`left: 12 px, bottom: 10 px`) on the underlying Dashboard.
3. **Canonical `totalAccuracy` upper-bound disclosure (`DIV-02`):** Page 1 `iattr` flagship query now emits `totalAccuracy: 'upper_bound'` (`upperBoundTotalElements: 148`, badge `Up to 148 (verifying)`, summary `at most 148 matches`, footer `≤148 candidates`) while strictly NOT leaking exact `138` before exhaustion.
4. **Gated MVP sort options (`DIV-01`):** Only `startTime_desc` (`Newest first`) is enabled; `startTime_asc`, `name_asc`, `name_desc`, `status_asc` render as `<option disabled>` marked `(pending verification)`.
5. **Inline stepper unavailable feedback (`DEF-UX-007`):** Inspector `↑ Prev` / `↓ Next` hitting an unavailable row renders focused `[data-testid="fte-inspector-step-error"]` + `[data-testid="fte-inspector-skip-btn"]` inside Evidence Inspector.
6. **Additional contract divergences verified (`DIV-03`, `DIV-14`):** Selecting all 4 statuses with empty text & `14d_auto` is rejected as non-narrowing (`DIV-03`); Dashboard `Shift+Enter` seeds clean search text with zero hidden flagship tags (`DIV-14`).

### Exact 125% Browser Zoom Methodology
Configured via Playwright browser context `{ viewport: { width: Math.round(W / 1.25), height: Math.round(H / 1.25) }, deviceScaleFactor: 1.25 }` — reproducing desktop Chromium `Ctrl`/`Cmd`+`+` 125% reflow zoom (`1024×576`, `1152×720`, `1536×864` CSS px; `window.devicePixelRatio = 1.25`; physical PNG `W×H`). Honest limitations vs native macOS Retina Chromium UI zoom: browser tab/URL chrome excluded, base DPR is `1×` (yielding `1.25` vs `2.5` on `2×` Retina), and Blink internal `zoomFactor` hairline rounding may differ by `≤ 1` physical px.

### Explicitly Unexecuted Items (Stage 1 Offline Boundary)
- Live VoiceOver / NVDA verbal screen-reader walkthrough (DOM ARIA, `inert`, focus rings, Tab trap & keyboard flows verified in Chrome).
- Native physical display OS DPI / `Cmd+` zoom on `2×` Retina hardware.
- Live staging BFF / RP 5.15.6 backend, non-admin RBAC (`MEMBER`/`CUSTOMER`/`PROJECT_MANAGER`/`OPERATOR`), PostgreSQL 18.6 query cancellation, and ingestion soak latency gates (`TC-STG-001..006`, pending post-Stop-Point-1 confirmation).

---

## 2. Executive Pass / Fail Comparison (`V3.0 → V3.1`)

| Suite / Area | V3.0 Opt A | **V3.1 Opt A** | V3.0 Opt B | **V3.1 Opt B** | V3.0 Opt C | **V3.1 Opt C** |
|---|---|---|---|---|---|---|
| **Prototype Hub (`index.html`)** | PASS *(minor P3)* | **PASS** *(0 backticks, CTAs above fold, favicon)* | — | — | — | — |
| **Viewport & 125% Zoom (84 runs)** | `0` doc ovf · `+2..7px` tbl ovf | **`0` doc · `0` tbl ovf · `0` clipped** | `0` doc · `+1..9px` tbl ovf | **`0` doc · `0` tbl ovf · `0` clipped** | `0` doc · `+2..7px` tbl ovf | **`0` doc · `0` tbl ovf · `0` clipped** |
| **Restore Pill Hit-Test (`collapsed`)** | FAIL (`4/4` blocked) | **PASS (`0/7` blocked)** | WARN (`27.1%` ovl) | **PASS (`0/7` blocked)** | PASS (`0–3.1%` ovl) | **PASS (`0/7` blocked)** |
| **Option C Popover Audit (URL + Click)** | — | — | — | — | FAIL (`lattr` broken; 0/12 URL) | **PASS (`12/12` URL + `12/12` click)** |
| **Primary Acceptance E2E (unassisted)** | FAIL (`DEF-UX-002`) | **PASS (100% unassisted, `collapsed`)** | FAIL (`004` + `002`) | **PASS (100% unassisted, `collapsed`)** | FAIL (`001` + `002`) | **PASS (100% unassisted, `collapsed`)** |
| **3× Page 3 Detail 6-Point Return** | PASS (clean) / FAIL (`Esc` post-tag) | **PASS 3/3 (Δ `0 px`, incl. `Esc` post-tag)** | PASS (clean) / FAIL (`Esc` post-tag) | **PASS 3/3 (Δ `0 px` + Split direct Δ `0 px`)** | PASS (clean) / FAIL (`Esc` post-tag) | **PASS 3/3 (Δ `0 px`, incl. `Esc` post-tag)** |
| **Inspector `Prev`/`Next` on Unavailable** | FAIL (`DEF-UX-007`) | **PASS (inline alert + Skip fwd/back)** | FAIL (`DEF-UX-007`) | **PASS (inline alert + Skip fwd/back)** | FAIL (`DEF-UX-007`) | **PASS (inline alert + Skip fwd/back)** |
| **Secondary & Edge Suites (10 per opt)** | `9 / 10` PASS | **`10 / 10` PASS** | `9 / 10` PASS | **`10 / 10` PASS** | `8 / 10` PASS | **`10 / 10` PASS** |
| **Locales / Themes / Densities (36 runs)** | `0` keys · `+2..6px` tbl ovf | **`0` issues (`0px` ovf, `en-GB`)** | `0` keys · `+1..4px` tbl ovf | **`0` issues (`0px` ovf, `en-GB`)** | `0` keys · `+1px` tbl ovf | **`0` issues (`0px` ovf, `en-GB`)** |
| **WCAG AA Contrast Audit (Opt A tokens)** | `11/11` L (`4.54:1`) · `11/11` D | **`11/11` L (`5.43:1`) · `11/11` D (`6.33:1`)** | Shared | Shared | Shared | Shared |
| **JS / Console / Network Errors** | `1` favicon 404 | **`0` total errors** | `0` | **`0` total errors** | `0` | **`0` total errors** |

---

## 3. V2 → V3.0 → V3.1 Quantitative Visibility Comparison (`1440×900`, Filters OPEN, Compact)

| Metric (`1440×900`, Filters OPEN) | V2 *(Failed)* | V3.0 Opt A | **V3.1 Opt A** | V3.0 Opt B | **V3.1 Opt B** | V3.0 Opt C (`iattr`) | **V3.1 Opt C (`lattr`)** |
|---|---:|---:|---:|---:|---:|---:|---:|
| **Table height (`collapsed` / `open`)** | `~185 px` | `719 / 689 px` | **`719 / 689 px` (`79.9%` VH)** | `698 / 668 px` | `698 / 668 px` (`77.6%` VH) | `640 / 640 px` | `640 / 640 px` (`71.1%` VH) |
| **Avg rendered row height** | `~74 px` | `68.8 px` | **`60.7 px`** | `70.2 px` | **`45.2 px`** | `70.4 px` | **`58.8 px`** |
| **Visible rows (`collapsed` full+part)** | `1+1` (~1.7) | `9+1` (eq 10.01) | **`10+1` (eq `11.35` · ~6.7× V2)** | `9+1` (eq 9.52) | **`13+1` (eq `14.77` · ~8.7× V2)** | `8+1` (eq 8.66) | **`9+1` (eq `10.37` · ~6.1× V2)** |
| **Visible rows (`harness=open`)** | `1+1` (~1.7) | `8+1` (eq 9.58) | **`10+1` (eq `10.85`)** | `8+1` (eq 9.09) | **`13+1` (eq `14.11`)** | `8+1` (eq 8.66) | **`9+1` (eq `10.37`)** |
| **Table area occluded by filter UI** | `0%` *(crushed)* | `0.0%` | **`0.0%`** | `24.3%` | **`24.3%`** | `7.7%` | `9.3%` *(7.7% `iattr`)* |
| **Scenario links covered** | `0` | `0 / 10` | **`0 / 11`** | `10 / 10` | **`14 / 14` (`100%`)** | `3 / 9` | `4 / 10` |
| **Rows mixing `L` & `C` tags on 1 line** | N/A | Yes (`+4L`) | **`0`** | Yes (`+4L`) | **`0`** | Yes (`+4L`) | **`0`** |
| **Sticky `Open in RP ↗` visible above fold** | N/A | No *(scrolled)* | **Yes** | Yes | **Yes** | Yes | **Yes** |

---

## 4. Full V3.1 Viewport & 125% Zoom Matrix (`clearing`, Flagship, Compact)

### 4.1 Production-Equivalent UI (`harness=collapsed`) — All 42 Runs `CLEAN` (`0` doc ovf, `0` tbl ovf, `0` clipped `RP ↗`, `0` clipped header controls, `0` mixed `L`/`C` tag lines, `0` duplicate visible `data-testid`s)

| Viewport (CSS px · DPR) | Opt | Filter | Table W×H (`%H`) | Avg Row H | V3.0 Full+Part | **V3.1 Full+Part (Eq)** | Occlusion % (Links) | Duration Shown |
|---|---|---|---|---:|---:|---:|---:|:---:|
| **`1280×720`** (1×) | **A** | Open / Closed | `1032×539` / `1280×539` (74.9%) | 61.1 / 60.4 px | 6+1 / 6+1 | **7+1 (8.33)** / **8+0 (8.42)** | **0.0%** (`0/8`) | 8/8 |
| `1280×720` (1×) | **B** | Open / Closed | `1254×518` (71.9%) | 57.7 px | 6+1 / 6+1 | **8+1 (8.46)** / **8+1 (8.46)** | **27.4%** (`9/9`) | **9/9** *(fixed!)* |
| `1280×720` (1×) | **C** | Open\* / Closed | `1227×471` (65.4%) | 58.9 px | 6+1 / 6+1 | **6+1 (7.48)** / **6+1 (7.48)** | 14.2% (`4/7`) | 7/7 |
| **`1440×900`** (1×) | **A** | Open / Closed | `1162×719` / `1440×719` (79.9%) | 60.7 / 60.1 px | 9+1 / 9+1 | **10+1 (11.35)** / **11+1 (11.46)** | **0.0%** (`0/11`) | 11/11 |
| `1440×900` (1×) | **B** | Open / Closed | `1414×698` (77.6%) | 45.2 px | 9+1 / 9+1 | **13+1 (14.77)** / **13+1 (14.77)** | **24.3%** (`14/14`) | 14/14 |
| `1440×900` (1×) | **C** | Open\* / Closed | `1380×640` (71.1%) | 58.8 px | 8+1 / 8+1 | **9+1 (10.37)** / **9+1 (10.37)** | 9.3% (`4/10`) | 10/10 |
| **`1728×1117`** (1×) | **A** | Open / Closed | `1450×936` / `1728×936` (83.8%) | 60.1 px | 12+1 / 14+1 | **14+1 (15.07)** / **14+1 (15.07)** | **0.0%** (`0/15`) | 15/15 |
| `1728×1117` (1×) | **B** | Open / Closed | `1702×915` (81.9%) | 44.6 px | 12+1 / 12+1 | **19+1 (19.86)** / **19+1 (19.86)** | **20.2%** (`20/20`) | 20/20 |
| `1728×1117` (1×) | **C** | Open\* / Closed | `1657×844` (75.6%) | 58.1 px | 15+1 / 15+1 | **14+0 (14.00)** / **14+0 (14.00)** | 5.9% (`4/14`) | 14/14 |
| **`1920×1080`** (1×) | **A** | Open / Closed | `1642×899` / `1920×899` (83.2%) | 60.1 px | 12+1 / 17+1 | **14+1 (14.46)** / **14+1 (14.46)** | **0.0%** (`0/15`) | 15/15 |
| `1920×1080` (1×) | **B** | Open / Closed | `1894×878` (81.3%) | 44.2 px | 15+0 / 15+0 | **18+1 (19.17)** / **18+1 (19.17)** | **18.2%** (`19/19`) | 19/19 |
| `1920×1080` (1×) | **C** | Open\* / Closed | `1718×809` (74.9%) | 58.1 px | 14+1 / 14+1 | **13+1 (13.40)** / **13+1 (13.40)** | 5.9% (`4/14`) | 14/14 |
| **`1280×720 @ 125%`** (`1024×576`) | **A** | Open / Closed | `798×395` / `1024×395` (68.6%) | 62.0 / 60.7 px | 3+1 / 4+1 *(+7px)* | **5+1 (5.89)** / **5+1 (6.01)** | **0.0%** (`0/6`) | 6/6 |
| `1280×720 @ 125%` (`1024×576`) | **B** | Open / Closed | `998×374` (64.9%) | 60.1 px | 3+1 / 3+1 *(+9px)* | **5+1 (5.72)** / **5+1 (5.72)** | **34.5%** (`6/6`) | 6/6 |
| `1280×720 @ 125%` (`1024×576`) | **C** | Open\* / Closed | `1006×332` (57.6%) | 60.4 px | 3+1 / 3+1 *(+7px)* | **4+1 (5.00)** / **4+1 (5.00)** | 21.8% (`3/5`) | 5/5 |
| **`1440×900 @ 125%`** (`1152×720`) | **A** | Open / Closed | `904×539` / `1152×539` (74.9%) | 61.6 / 60.7 px | 5+1 / 6+1 *(+2px)* | **7+1 (8.26)** / **7+1 (8.38)** | **0.0%** (`0/8`) | 8/8 |
| `1440×900 @ 125%` (`1152×720`) | **B** | Open / Closed | `1126×518` (71.9%) | 58.0 px | 5+1 / 5+1 *(+1px)* | **8+1 (8.41)** / **8+1 (8.41)** | **30.6%** (`9/9`) | 9/9 |
| `1440×900 @ 125%` (`1152×720`) | **C** | Open\* / Closed | `1134×502` (69.7%) | 59.5 px | 5+1 / 5+1 *(+2px)* | **7+1 (7.94)** / **7+1 (7.94)** | 14.4% (`4/8`) | 8/8 |
| **`1920×1080 @ 125%`** (`1536×864`) | **A** | Open / Closed | `1258×683` / `1536×683` (79.1%) | 60.7 / 60.1 px | 9+1 / 9+1 | **10+1 (10.75)** / **10+1 (10.86)** | **0.0%** (`0/11`) | 11/11 |
| `1920×1080 @ 125%` (`1536×864`) | **B** | Open / Closed | `1510×662` (76.6%) | 44.9 px | 8+1 / 8+1 | **13+1 (14.08)** / **13+1 (14.08)** | **22.8%** (`14/14`) | 14/14 |
| `1920×1080 @ 125%` (`1536×864`) | **C** | Open\* / Closed | `1473×606` (70.2%) | 58.5 px | 9+1 / 9+1 | **9+1 (9.85)** / **9+1 (9.85)** | 9.2% (`4/10`) | 10/10 |

*\*Option C "Open" clicked **`fte-pill-lattr`** (`Launch tags` popover, fixed in V3.1!). Note: on `1728×1117` & `1920×1080`, Option A closed & Option C rows stay at strict 2-line `L`/`C` micro-tags (`~58–60 px`), slightly below V3.0's accidental 1-line mix (`48.8–50.9 px`), trading ~1–3 ultra-wide rows for crisp horizontal Launch vs Case tag separation everywhere.*

### 4.2 Default Review Bar (`harness=open`, `+30 px` top bar) — Filters OPEN (`0` overflow / `0` clipped everywhere)

| Viewport | Option A (`%H` · Full+Part / Eq) | Option B (`%H` · Full+Part / Eq) | Option C (`%H` · Full+Part / Eq) |
|---|---|---|---|
| `1280×720` | `509 px` (`70.7%` · **7+0** / 7.84) | `488 px` (`67.8%` · **7+1** / 7.94) | `464 px` (`64.4%` · **6+1** / 7.36) |
| `1440×900` | `689 px` (`76.6%` · **10+1** / 10.85) | `668 px` (`74.2%` · **13+1** / 14.11) | `640 px` (`71.1%` · **9+1** / 10.37) |
| `1728×1117` | `906 px` (`81.1%` · **14+1** / 14.57) | `885 px` (`79.2%` · **18+1** / 19.18) | `844 px` (`75.6%` · **14+0** / 14.00) |
| `1920×1080` | `869 px` (`80.5%` · **13+1** / 13.96) | `848 px` (`78.5%` · **18+1** / 18.49) | `809 px` (`74.9%` · **13+1** / 13.40) |
| `1280×720 @ 125%` | `365 px` (`63.4%` · **4+1** / 5.40) | `344 px` (`59.7%` · **4+1** / 5.22) | `302 px` (`52.4%` · **4+1** / 4.51) |
| `1440×900 @ 125%` | `509 px` (`70.7%` · **6+1** / 7.77) | `488 px` (`67.8%` · **7+1** / 7.89) | `472 px` (`65.6%` · **6+1** / 7.43) |
| `1920×1080 @ 125%` | `653 px` (`75.6%` · **9+1** / 10.26) | `632 px` (`73.1%` · **12+1** / 13.41) | `606 px` (`70.2%` · **9+1** / 9.85) |

---

## 5. Scenario Execution Matrix (V3.1 — Mapped to Versioned QA IDs)

> **Dataset Capacity vs Simulated Server Coverage Disclosure:** All tests ran strictly against offline mock data in `shared-data.js`: **`clearing`** (`324` simulated leaf rows / `28` launches; flagship `138` `FAILED` = 3 pages @ `50/page`, simulated pre-post-filter `upperBoundTotalElements = 148`, `142` w/ `INTERRUPTED`) and **`payments-api`** (`154` simulated leaf rows / `23` launches; `21` completed in 14d → Path D cap **`18`**, `72` `FAILED` = 3 pages @ `25/page`). Labels like `200 of 540 launches` are simulated mock metadata, NOT live staging capacity.

| Scenario | Linked QA ID(s) | Opt A | Opt B | Opt C | V3.1 Verified Evidence |
|---|---|---|---|---|---|
| Hub & links + above-fold CTAs + favicon | `TC-UX-001` | — | — | — | **PASS** (`en-GB`, 0 backticks, 3 CTAs `bottom: 755–811 px <= 900`, HTTP 200 links, 0 console errors) |
| 4 base viewports + 3× `125%` zoom (84 runs) | `TC-UX-001` | **PASS** | **PASS** | **PASS** | `0 px` doc & table overflow, `0` clipped `RP ↗`, `0` mixed `L`/`C` tag lines |
| Restore pill (`harness=collapsed`, 21 runs) | `TC-UX-001`, `TC-PAGE-001` | **PASS** | **PASS** | **PASS** | `0/21` blocked (`trial: true` click passed everywhere); inline `.fte-ctx-strip` (A/B) & `.optc-head-right` (C); bottom-left on Dashboard |
| `#pj-global-search` local filter + `/` + 4 entry points + `DIV-14` | `TC-UX-002` | **PASS** | **PASS** | **PASS** | `/` local filter `epoch=0`; `Shift+Enter` clean-seeded `margin` with **zero hidden flagship tags** (`DIV-14`), `Alt+Shift+F`, zero-match CTA, split icon button |
| Launch vs Case tag separation | `TC-UX-003` | **PASS** | **PASS** | **PASS** | Slate-cobalt vs plum-indigo + `Launch`/`Case` (`L`/`C`, `运`/`例`, `運`/`例`) on strictly separated horizontal lines (`0` mixed rows) |
| Zero queries while editing + draft diff | `TC-UX-004` | **PASS** | **PASS** | **PASS** | `epoch` unchanged across status/`lattr`/`iattr` edits; dashed amber add + strikethrough remove + `Unapplied changes`; `0` stuck suggestions |
| Unassisted `Failed` + `lattr` + `iattr` + Page 1 `DIV-02` | `TC-UX-005`, `TC-TAG-003`, `TC-PAGE-005`, `TC-IDENT-004` | **PASS** | **PASS** | **PASS** | Real `fte-pill-lattr` click on C; Opt B drawer closed on `Apply & search`; `50` rows; `totalAccuracy='upper_bound'` (`148`, `Up to 148 (verifying)`), NO fake `138` leak; `#4316` trap `0` leaked |
| Paginate to Page 3 (`101–138`) w/ `harness=collapsed` | `TC-UX-005`, `TC-PAGE-001` | **PASS** | **PASS** | **PASS** | Real `Next →` clicks; `38` rows (`101–138 of 138`, `totalAccuracy='exact'`) |
| 3 consecutive Page 3 details (`Back`, `Back`, `Esc` post-`addTag`) | `TC-UX-005`, `TC-UX-007`, `TC-IDENT-001/006` | **PASS** | **PASS** | **PASS** | **All 6 invariants 3/3** on A, B, C: exact `(project, launchId, itemId)`, reused `result` & `epoch`, applied + uncommitted `settlement-draft-keep` draft, sort/pageSize, `page=3`, **`Δ 0 px`**, exact `activeElement`, Dashboard untouched, sticky `Open in RP ↗` visible (`rpVis=true`). Opt B Split direct click also `Δ 0 px`! |
| `Alt+←` return & Inspector `Prev`/`Next` stepper w/ unavailable row | `TC-UX-009`, `TC-UX-011`, `TC-IDENT-006` | **PASS** | **PASS** | **PASS** | `Alt+←` closes cleanly; row `108 → 109 (403)` displays focused `fte-inspector-step-error` + `Skip to next row →` → advances to `110` (`#91110`), reverse `110 → 109 → 108` also passes |
| `DIV-01` disabled gated sorts & `DIV-03` all-4-status rejection | `TC-FUNC-003`, `TC-FUNC-010` | **PASS** | **PASS** | **PASS** | Only `startTime_desc` enabled (4 others `<option disabled>`); all 4 statuses alone rejected inline (`0` queries) |
| Project switch `clearing` → `payments-api` + Path D Page 3 | `TC-AUTH-005`, `TC-UX-006`, `TC-STRAT-011/012` | **PASS** | **PASS** | **PASS** | Clears stale results, draft & open detail; generic flat tags (`branch:`, `service:`, `smoke`, `nightly`); Path D `18 of 21`; Page 3 @ `25/page` = `22` rows |
| Unavailable targets Page 3 (`106`/`109`/`112`) | `TC-UX-011`, `TC-IDENT-006` | **PASS** | **PASS** | **PASS** | Inline row alerts, zero substitution w/ sibling `TC-MRG-0244`, adjacent row `104` opens cleanly |
| Long unbreakable names (`SCALE-02`) | `TC-UX-008` | **PASS** | **PASS** | **PASS** | `overflow-wrap: anywhere`, `0 px` overflow, `0` column bleed at `1280` & `1440` |
| Validation, empty state, tag comma/colon/bare/OR rules | `TC-FUNC-001..004`, `TC-TAG-001..007` | **PASS** | **PASS** | **PASS** | `14d_auto`, 1-char, 401-char, commas rejected; `build:rel:2026.12.05-rc1` & `eod-critical` accepted; Launch 1-key OR ok / 2nd blocked; Case OR blocked (now incl. real `fte-pill-lattr` click on C!) |
| Case-sensitive `testCaseId` & duplicate physical IDs | `TC-FUNC-005`, `TC-IDENT-001/003` | **PASS** | **PASS** | **PASS** | `TC-SET-0412` → `14`, `tc-set-0412` → `3`; `TC-MRG-0108` pair opens distinct `itemId`s |
| Changing criteria + Discard draft | `TC-UX-004`, `TC-UX-008` | **PASS** | **PASS** | **PASS** | Reverts `draft === applied` with `0` queries |
| Cancel slow in-flight search (`3.2s`) | `TC-OPS-005`, `TC-UX-008` | **PASS** | **PASS** | **PASS** | Keeps `50` prior rows; stale response dropped after `3.4s` |
| Keyboard: ARIA, `inert`, `Tab`/`Shift+Tab` trap, `Enter`/`Space`, layered `Esc`, exact trigger return | `TC-UX-009` | **PASS** | **PASS** | **PASS** | `.pj-root` `inert=true`; `0` Tab escapes (45 fwd + 15 back from `body`); visible focus rings; `Enter`/`Space` open; 3-layer `Esc` (`lattr` on all 3 options); exact focus return to `pj-open-cross-search-btn` |
| Historical (`#3812`) & excluded launches (`#4298`, `#4295`, `#4294`) | `TC-UX-010`, `TC-FUNC-007` | **PASS** | **PASS** | **PASS** | All 4 open exact details w/ badges; Dashboard anchor stays `#4235` |
| Degraded/error states (`409 mod/del`, `429`, `410`, `504`, `403`, no-suggest) | `TC-STRAT-003/004`, `TC-PAGE-003`, `TC-AUTH-004`, `TC-OPS-001/004`, `TC-TAG-009` | **PASS** | **PASS** | **PASS** | `409_mod` opt-in keeps criteria (`≤18`); distinct `409_del` vs `unconfigured`; `429` 2s countdown + 50 rows; `410`/`504` preserve table; `403` wipes results & detail; manual `Enter` tag add works w/ no suggestions |
| Locales (`en-GB`, `zh-CN`, `zh-TW`), Themes, Densities (36 checks) | `TC-UX-011` | **PASS** | **PASS** | **PASS** | `0` issues across all 36 combos; `en→en-GB`, `zh-CN→zh-CN`, `zh-TW→zh-HK`; Opt A avg H `64.1 px` compact → `73.7 px` comfortable |

---

## 6. Full Defect Audit Trail (`V3.0 Initial → V3.1 Re-Verification`)

### 6.1 V3.0 Defects (`DEF-UX-001..012`) — All 12 `VERIFIED_FIXED`

| ID | Sev | Option(s) | QA ID(s) | V3.0 Defect Summary | V3.1 Status | Exact V3.1 Verification Evidence |
|---|---|---|---|---|---|---|
| **DEF-UX-001** | **P0** | C + Hub | `TC-UX-003/005`, `TC-TAG-001/002/007` | Launch tags pill (`fte-filter-toggle`) shadowed `data-toggle-popover="lattr"`; `?popover=*` URL deep-links wiped on boot. | **`VERIFIED_FIXED`** | Renamed to `fte-pill-lattr`; `12/12` popover checks open via **both** `?popover=` URL & real click (`aria-expanded="true"`). Shot: [`optc_1440x900_filters_open.png`](./screenshots/optc_1440x900_filters_open.png) |
| **DEF-UX-002** | **P1** | A, B, C | `TC-UX-005/009`, `TC-TAG-009` | Stuck `openSuggestScope` after `addTag()` kept dropdown floating & swallowed first `Escape` inside Inspector. | **`VERIFIED_FIXED`** | `openSuggestScope === null` & `dropdownVisible === false` after `addTag()` and `runSearch()`; **1st `Escape`** closes Inspector on A, B, C (isolated + E2E). Shots: [`opta_draft_diff_1440.png`](./screenshots/opta_draft_diff_1440.png), [`opta_1440x900_detail_p3.png`](./screenshots/opta_1440x900_detail_p3.png) |
| **DEF-UX-003** | **P1** | A, B, C | `TC-UX-009` | `Tab`/`Shift+Tab` focus trap escaped outside `role="dialog"` after `innerHTML` dropped focus to `<body>`; `.pj-root` not `inert`. | **`VERIFIED_FIXED`** | `45` fwd `Tab` + `15` back `Shift+Tab` (from forced `document.body.focus()`) stayed 100% inside `fte-dialog`; `.pj-root` `inert=true` on A, B, C. |
| **DEF-UX-004** | **P1** | B | `TC-UX-001/004/005` | `Apply & search` in Option B floating drawer left drawer & scrim open, blocking rows & `Next →`. | **`VERIFIED_FIXED`** | `filtersOpenAfterApply: false`, `panelVisible: false`, `nextBlockedByScrim: false`; unassisted E2E paginated immediately after submit. |
| **DEF-UX-005** | **P1** *(proto)* | A, B, C | `TC-UX-001/005`, `TC-PAGE-001` | Collapsed `V3 bar` restore pill covered `69.8%` of `Next →` on Option A (`27.1%` on B), intercepting clicks. | **`VERIFIED_FIXED`** | **`0 / 21` blocked** across A/B/C × 7 viewports (`0%` overlap on `Next →`, `trial: true` click passes). Inline in `.fte-ctx-strip` (A/B) & `.optc-head-right` (C); bottom-left (`12px, 10px`) on Dashboard. |
| **DEF-UX-006** | **P2** | A, B, C | `TC-UX-004/008/011` | Full-sheet `140–160 ms` CSS entrance animations replayed on every keystroke/click (Dashboard ghosting flicker). | **`VERIFIED_FIXED`** | One-shot `.is-entering` guards (`animateSheet`/`animateInspector`/`animateDrawer`/`animatePopover`). `badRunning: []`, `dlgOpacity: 1` immediately on keystroke & locale change. Shots (`20–25 ms` post-update): [`opta_dark_zhTW_1440.png`](./screenshots/opta_dark_zhTW_1440.png), [`opta_draft_diff_1440.png`](./screenshots/opta_draft_diff_1440.png), [`opta_err429_preserved_1440.png`](./screenshots/opta_err429_preserved_1440.png) |
| **DEF-UX-007** | **P2** | A, B, C | `TC-UX-011`, `TC-IDENT-006` | Inspector `Prev`/`Next` stepper silently stalled when adjacent row was unavailable (`404`/`403`/`unavailable`). | **`VERIFIED_FIXED`** | Row `108 → 109 (403)` displays focused inline `fte-inspector-step-error` + `Skip to next row →` (no substitution); Skip advances to `#91110`; reverse `110 → 109 → 108` verified on A, B, C. Shot: [`opta_stepper_error_p3_1440.png`](./screenshots/opta_stepper_error_p3_1440.png) |
| **DEF-UX-008** | **P2** | A, B, C | `TC-UX-001/003` | Multi-line micro-tag wrapping inflated rows to `68.5–93.2 px` & mixed `+4L` onto `Case` line. | **`VERIFIED_FIXED`** | Strict 2-line `L`/`C` micro-tags (`0` mixed rows across 84 runs); row heights cut to `44.2–62.0 px`; Opt A rose to `7+1` (`1280`), **`10+1` (`1440`)**, `5+1` (`1280@125%`); Opt B rose to **`13+1` (`1440`)**, **`19+1` (`1728`)**. Shots: [`opta_1440x900_filters_open.png`](./screenshots/opta_1440x900_filters_open.png), [`opta_1280x720_zoom125_filters_open.png`](./screenshots/opta_1280x720_zoom125_filters_open.png) |
| **DEF-UX-009** | **P2** | A, B, C | `TC-UX-001/011` | `1–9 px` internal table horizontal overflow clipped right edge of `RP ↗` at `125%` zoom, CJK, and Comfortable density. | **`VERIFIED_FIXED`** | **`0 px` table overflow & `0` clipped `RP ↗`** across all 84 viewport runs AND all 36 locale/theme/density combos. |
| **DEF-UX-010** | **P2** | C | `TC-UX-001/007/011` | Header dropped `Dashboard preserved` pill, Density & Locale at `≤1160px` (`1440 @ 125%`) despite blank space. | **`VERIFIED_FIXED`** | All 4 controls (`ctxPill` incl. Baseline `#4234`, `V3 bar`, `Compact`, `EN ▾`) visible & unclipped at both `1152×720` AND `1024×576`. Shots: [`optc_1440x900_zoom125_filters_open.png`](./screenshots/optc_1440x900_zoom125_filters_open.png), [`optc_1280x720_zoom125_filters_open.png`](./screenshots/optc_1280x720_zoom125_filters_open.png) |
| **DEF-UX-011** | **P2** | B | `TC-UX-001/005` | Split View clipped top half of active row, double-wrapped left footer, clipped `Last 14 days (default`, hid `Duration` `<1380px`. | **`VERIFIED_FIXED`** | `activeRowTopClippedPx: 0`, `activeRowBottomClippedPx: 0`, single `16 px` footer (`101–138 / 138`), `182 px` window select unclipped, `Duration` visible at `1280×720` (`9/9` rows). Shot: [`optb_1440x900_detail_p3.png`](./screenshots/optb_1440x900_detail_p3.png) |
| **DEF-UX-012** | **P3** | Hub + all | `TC-UX-006/009/011` | Literal backticks in `index.html`, CTAs below fold, `sys-test-irs` placeholder on `payments-api`, `1 matching executions`, `lang="en"`, close focus fallback, missing favicon 404. | **`VERIFIED_FIXED`** | All 6 sub-items fixed: `0` backticks, CTAs `bottom ≤ 811 px`, `nightly-e2e or checkout-api` in all 3 locales, `1 matching execution`, `lang="en-GB"`, focus returns to `pj-open-cross-search-btn`, inline `data:,` favicon (`0` console errors). |

### 6.2 Newly Observed V3.1 Cosmetic Items (`P3` Only — Zero `P0`/`P1`/`P2` Regressions)

| ID | Sev | Option(s) | Viewport(s) | Summary & Evidence | Recommended Polish *(non-blocking)* |
|---|---|---|---|---|---|
| **DEF-UX-013** | **P3** | **B** *(+ wide select on A/C)* | `1440×900` Split View | Disabled MVP sort option labels (`Scenario A → Z (pending verification)` from `DIV-01`) stretch the native `[data-testid="fte-sort-select"]` width (`~200 px`), causing Option B's narrow left Split-View summary label to truncate to **`Showing 101–138 · 138 match...`**. Evidence: [`optb_1440x900_detail_p3.png`](./screenshots/optb_1440x900_detail_p3.png). | Cap `max-width: 128–140px` on `[data-testid="fte-sort-select"]` in split mode (or tighten disabled suffix to `(soon)` / `(locked)`). |
| **DEF-UX-014** | **P3** | **Hub, A, C** | `1280`–`1440` | **(a)** `Executed` column wraps `5 Dec,` / `10:58` / `4.2s` onto 3 stacked lines in A & C after tightening widths for `DEF-UX-009` ([`opta_1440x900_filters_open.png`](./screenshots/opta_1440x900_filters_open.png)). **(b)** On `index.html` ([`hub_light_1440.png`](./screenshots/hub_light_1440.png)), `Launch Option A →` (`top: 781 px`) sits `26 px` lower than B/C (`top: 755 px`) due to 1-line vs 2-line quick-links underneath. **(c)** Hub subtitle still reads `"post-tightening re-measurement pending"` — ready to update with V3.1 measured counts. | Widen `Executed` column by `~16 px` (`white-space: nowrap` on date+time); align card CTA rows horizontally; optionally update Hub subtitle with final V3.1 row counts. |

---

## 7. Independent Visual Inspection Summary (V3.1 Fresh Captures)

Visually inspected via `read_file`: `hub_light_1440.png`, `opta_1280x720_filters_open.png`, `opta_1440x900_filters_open.png`, `opta_1440x900_detail_p3.png`, `opta_stepper_error_p3_1440.png`, `opta_draft_diff_1440.png`, `opta_1440x900_zoom125_filters_open.png`, `opta_1280x720_zoom125_filters_open.png`, `opta_dark_zhTW_1440.png`, `opta_payments_pathd_1440.png`, `opta_longnames_1280.png`, `opta_err429_preserved_1440.png`, `optb_1440x900_filters_open.png`, `optb_1440x900_detail_p3.png`, `optc_1440x900_filters_open.png`, `optc_1440x900_detail_p3.png`, `optc_1440x900_zoom125_filters_open.png`, `optc_1280x720_zoom125_filters_open.png`.

- **Surface stability:** Rapid post-update captures (`20–25 ms` after toggling theme twice in `opta_dark_zhTW_1440.png`, adding `env:uat` in `opta_draft_diff_1440.png`, triggering `429` in `opta_err429_preserved_1440.png`, stepping onto `403` in `opta_stepper_error_p3_1440.png`) are all **100% solid opaque** with zero ghosting or flicker.
- **Tag grammar:** Strict 2-line `L` (cobalt) / `C` (plum) micro-tag separation across all 3 options dramatically improves scannability and raises visible row count simultaneously — especially at `1280×720 @ 125%` (`1024×576`), where Option A jumped from `3+1` cramped clipped rows to **`5+1` spacious, crisp, unclipped rows**.
- **Contrast:** Light-mode `--ink-muted` refinement boosted the lowest sampled ratio from `4.54:1` → **`5.43:1`** (`contextStrip`), giving comfortable WCAG AA headroom across all `11/11` Light and `11/11` Dark samples (`min 6.33:1` dark).
- **Sticky inspector actions:** Option A's new sticky bottom footer in [`opta_1440x900_detail_p3.png`](./screenshots/opta_1440x900_detail_p3.png) & [`opta_stepper_error_p3_1440.png`](./screenshots/opta_stepper_error_p3_1440.png) keeps `Open item in ReportPortal ↗` and `Open launch #… in RP ↗` visible above the fold, matching Options B and C.

---

## 8. Independent Option Ranking (V3.1 — Unchanged, All 3 Now Fully Operable)

1. **1st — Option A (`option-a-workspace-sheet.html`) — CONFIRMED Recommended MVP Default:** Only layout with **`0.0%` table occlusion** with filters open across all 7 viewports/zooms, keeping Launch & Case tag sections simultaneously visible beside **`7+1` (`1280`), `10+1` (`1440`), `14+1` (`1728`/`1920`), `5+1` (`1280@125%`), and `7+1` (`1440@125%`)** unobscured rows. Highest `v0.5.7` grammar cohesion; sticky inspector RP footer; all V3.0 defects verified fixed.
2. **2nd — Option B (`option-b-split-drawer.html`) — Strong Runner-Up:** Best raw row density (`13+1` at `1440`, **`19+1` at `1728`**) and fastest docked Split View for triaging consecutive failures (`Δ 0 px` even on direct list clicks!). Remains #2 because the floating `344 px` left filter drawer structurally occludes **100% of visible scenario titles (`18.2%–34.5%` area)** whenever adjusting tags. Consider Option B's optional `Dock split view` toggle on Option A as a v1.1 enhancement.
3. **3rd — Option C (`option-c-command-focus.html`) — Now Fully Operable (Unblocked):** `P0` Launch tags pill & `1440 @ 125%` header visibility are cleanly fixed. Best dimmed-Dashboard modal framing and widest 2-column stack-trace reading view, but single-popover filtering slows iterative two-level tag queries, modal margins cost `5–10%` table height, and sub-view detail hides sibling rows.
