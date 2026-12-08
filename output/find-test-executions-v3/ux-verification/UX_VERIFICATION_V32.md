# Independent UX Verification Report — **V3.2 → V3.2.1 (`option-hybrid-final.html`)**

> **Stage:** Checkpoint 1 Round 2 — Unified Sheet & Adaptive Investigation *(pre-implementation offline prototype audit & V3.2.1 surgical micro-fix re-verification)*  
> **Role:** Independent UX Verification Agent *(strictly independent from UI/UX Designer Agent)*  
> **Date:** 2026-12-06  
> **Audit Trail:** **V3.2 initial audit** (`CONDITIONAL PASS` — `1 P0`, `3 P1`, `1 P2`, `3 P3`) → **V3.2.1 surgical micro-fix re-verification** (**`PASS` — `0 P0`, `0 P1`, `0 P2`, `2 P3` notes**)  
> **Target Prototype:** [`option-hybrid-final.html`](../prototype/option-hybrid-final.html) + updated Hub [`index.html`](../prototype/index.html) + additive `shared-*.js` *(V3.1 `option-a/b/c` preserved untouched & regression-smoked)*  
> **Prototype / Contract / Production Files Modified by UX Verification Agent:** **ZERO** *(existing V3.1 verification artifacts `verify_v3.mjs`, `metrics.json`, `UX_VERIFICATION_REPORT.md`, and `screenshots/` preserved intact!)*  
> **Human Acceptance Status:** **PENDING** — automated & agent verification **cannot** substitute for explicit initiating-user sign-off.  
> **Updated Verdict (V3.2.1):** **`PASS — READY FOR HUMAN ACCEPTANCE REVIEW`**  
> *All blocking & substantive V3.2 defects (`DEF-V32-001` P0, `DEF-V32-002/003/004` P1, `DEF-V32-005` P2) plus both UI polish items (`DEF-V32-007/008` P3) are **`VERIFIED_FIXED`** in real Google Chrome `158.0.8127.108`. Across the board, **12 / 12 prioritized workflows PASS**, **12 / 12 locale/theme/density combos PASS**, **17 / 17 Light & 17 / 17 Dark WCAG AA samples PASS**, **21 / 21 browse geometries are CLEAN**, **28 / 28 popover checks PASS**, **live dynamic resize preserves `Δ 0 px` & focus**, **3 / 3 V3.1 prototypes pass regression smoke**, and **`0` JS/console/network/external errors** occurred. Only two harmless `P3` notes remain: standalone HTTP-root `../design/*.md` links (`DEF-V32-006`) and slight trailing ellipsis on the `(20 launches)` parenthetical inside the narrow Split left-rail subbar (`DEF-V32-009`).*

---

## 1. Environment, Browser, Zoom Methodology & Run Summary (`V3.2 → V3.2.1`)

| Item | V3.2 Initial Audit | **V3.2.1 Re-Verification** |
|---|---|---|
| **Browser Binary** | Real **Google Chrome `158.0.8127.108`** (headless) · Node `v22.14.0` · `playwright-core` | Same — **Google Chrome `158.0.8127.108`** · Node `v22.14.0` · `playwright-core` |
| **Offline Server** | Ephemeral Node `http.createServer` on `127.0.0.1:0` (`Cache-Control: no-store`), closed in `finally` | Same — `127.0.0.1:0` (`no-store`), closed cleanly in `finally` |
| **Local Requests / Errors** | `647` reqs · `0` external · `0` failed · `0` app HTTP ≥ 400 · `0` console · `0` `pageerror` | **`642` reqs · `0` external · `0` failed · `0` app HTTP ≥ 400 · `0` console · `0` `pageerror`** |
| **125% Zoom Method** | `{ viewport: { width: Math.round(W/1.25), height: Math.round(H/1.25) }, deviceScaleFactor: 1.25 }` → `1024×576`, `1152×720`, `1536×864` CSS px (`DPR = 1.25`). *Limitations vs native macOS Retina zoom:* excludes browser tab/URL chrome, uses base DPR `1×` (`1.25` vs `2.5` on `2×` Retina), Blink hairline sub-pixel rounding may differ `≤ 1 px`. | Same *(identical methodology & disclosed limitations)* |
| **Reproducible Script** | [`verify_v32.mjs`](./verify_v32.mjs) | [`verify_v32.mjs`](./verify_v32.mjs) *(extended w/ explicit `DEF-V32-001..005`, `007`, `008` assertions; exit code `0`)* |
| **Metrics / Screenshots** | `metrics-v32.json` · 19 PNGs (`16` visually inspected via `read_file`) | [`metrics-v32.json`](./metrics-v32.json) · **19 refreshed PNGs** in [`screenshots-v32/`](./screenshots-v32/) (**`7` key V3.2.1 PNGs** visually inspected via `read_file`)\* |
| **Unexecuted (Offline Boundary)** | Live VoiceOver/NVDA verbal testing, physical Retina `Cmd+` DPI scaling, live staging BFF/RP 5.15.6 non-admin RBAC/PostgreSQL cancellation/soak latency (`TC-STG-001..006`). | Same *(offline prototype boundary unchanged)* |

*\*Fresh V3.2.1 PNGs visually inspected via `read_file`: `v32_1440x900_browse.png`, `v32_1440x900_split_p3.png`, `v32_1280x720_split_p3.png`, `v32_dashboard_harness_open_1440.png`, `v32_dark_zhTW_split_1440.png`, `v32_payments_pathd_1440.png`, and `v32_1440x900_expand_longlog.png`.*

### High-Level Pass / Fail Delta (`V3.2 → V3.2.1`)

| Verification Suite | V3.2 Initial | **V3.2.1 Re-Verification** | Notes |
|---|---:|---:|---|
| **Viewport & 125% Zoom Geometry Matrix** (7 viewports × `{collapsed flagship, open flagship, collapsed heavy}`) | `21 / 21` CLEAN | **`21 / 21` CLEAN** | `0 px` doc & table overflow, `0` clipped `RP ↗`, `0` clipped header controls, `0` mixed `L`/`C` lines, `Executed ≤ 2` lines, header locked **`111 px`** (Band 3 **`34 px`**) even w/ 13–14 chips, `V3 bar` `0 px` overlap w/ `Next →`. |
| **Facet Popover Audit** (7 viewports × 4 popovers: `status`, `window`, `lattr`, `iattr`) | `28 / 28` URL & click | **`28 / 28` URL & click** | `0` left/right/bottom viewport clips across all 7 viewports. |
| **Adaptive Detail Mode (`ResizeObserver`)** | `7 / 7` matched | **`7 / 7` matched** | `5` `split` (`≥ 1180 px`), `2` `overlay` (`< 1180 px`). |
| **Live Dynamic Resize** (`1440 split → 1152 overlay → 1440 split`) | PASS | **PASS** | `#91110`, draft `resize-draft-keep`, Page `3`, `savedScrollTop=440` preserved; return **`Δ 0 px`**, exact focus `fte-row-link-4314-91110`. |
| **12 Prioritized User Workflows** | `9 / 12` PASS *(3 FAIL)* | **`12 / 12` PASS *(0 FAIL)*** | `WF-1`, `WF-8`, `WF-11` all flipped `FAIL → PASS` after fixing `DEF-V32-001..004`. |
| **Locales (`en-GB`, `zh-CN`, `zh-HK`) × Themes × Densities** | `0 / 12` clean *(`[object Object]`)* | **`12 / 12` PASS *(0 issues)*** | `0` `[object Object]`, `fte-coverage-badge` mounted in all 12 runs, `0 px` doc/table overflow, `0` raw i18n keys, `0` internal jargon. |
| **WCAG AA Contrast Audit** *(incl. `coverageBadge` + `#1b2a3a` log header)* | `16 / 16` Light · `16 / 16` Dark | **`17 / 17` Light · `17 / 17` Dark** | Light min **`5.68:1`** (`tableHeader`), `coverageBadge` **`8.08:1`**, log hdr `11.55:1`, log body `13.04:1`. Dark min **`6.13:1`** (`contextPill`), `coverageBadge` **`6.78:1`**, log hdr `11.55:1`, log body `15.42:1`. |
| **Updated Hub (`index.html`)** | `23 / 23` proto links `200` (`2` md `404`) | **`23 / 23` proto links `200` (`2` md `404`)** | V3.2 hero CTA above fold (`bottom: 586 px ≤ 900`), V3.1 ref CTAs aligned (`Δ = 0 px`, `top: 1004 px`), `0` backticks, `0 px` overflow (`1280` & `1440`). `2` `../design/*.md` links `404` when serving `prototype/` standalone (`DEF-V32-006`). |
| **V3.1 Regression Smoke (`option-a`, `option-b`, `option-c`)** | `3 / 3` PASS | **`3 / 3` PASS** | `50` rows, detail open/close, Page 2 pagination, `0` JS/console errors. |
| **Open Defects by Severity** | `1 P0 · 3 P1 · 1 P2 · 3 P3` | **`0 P0 · 0 P1 · 0 P2 · 2 P3`** | Zero blocking, critical, or major defects remain. |

---

## 2. Quantitative Comparison: `V2 → V3.1 (A / B / C) → V3.2.1 Hybrid` (`clearing`, Flagship, Compact, `harness=collapsed`)

| Viewport (CSS px · DPR) | V2 *(Failed)* | V3.1 Opt A *(open)* | V3.1 Opt B *(open / closed)* | V3.1 Opt C *(open)* | **V3.2.1 Browse (Header / Table H / Rows / Avg H)** | **V3.2.1 `lattr` Popover Occ %** | **V3.2.1 Detail Mode (`L` \| `R` px · Split Rows `V3.2→V3.2.1` · `C` Trunc)** |
|---|---|---|---|---|---|---|---|
| **`1280×720`** (1×) | `< 1` | 7+1 (8.33) | 8+1 *(27.4% occ)* | 6+1 (7.48) | `111 px` · `520 px` (`72.2%`) · **8+1 (9.78)** · `50.4 px` | `12.6%` (`5/9`) | **`split`** (`423` \| `822` · `5+1→`**`4+1`** · **`0/10`**) |
| **`1440×900`** (1×) | `~1.7` | 10+1 (11.35) | 13+1 *(24.3% occ)* | 9+1 (10.37) | `111 px` · `700 px` (`77.8%`) · **12+1 (13.50 · ~7.9× V2!)** · `49.8 px` | `8.3%` (`5/13`) | **`split`** (`476` \| `925` · `8+1→`**`6+1`** · **`0/10`**) |
| **`1728×1117`** (1×) | N/A | 14+1 (15.07) | 19+1 *(20.2% occ)* | 14+0 (14.00) | `111 px` · `894 px` (`80.0%`) · **17+1 (17.62)** · `49.2 px` | `5.4%` (`5/18`) | **`split`** (`539` \| `1143` · `12+1→`**`9+1`** · **`0/10`**) |
| **`1920×1080`** (1×) | N/A | 14+1 (14.46) | 18+1 *(18.2% occ)* | 13+1 (13.40) | `111 px` · `880 px` (`81.5%`) · **17+0 (17.34)** · `49.2 px` | `5.2%` (`5/17`) | **`split`** (`539` \| `1258` · `12+1→`**`9+1`** · **`0/10`**) |
| **`1280×720 @ 125%`** (`1024×576`) | N/A | 5+1 (5.89) | 5+1 *(34.5% occ)* | 4+1 (5.00) | `111 px` · `382 px` (`66.3%`) · **5+1 (5.85)** · `60.6 px` (`+1 more ▾`) | `21.1%` (`4/6`) | **`overlay`** (`780 px` drawer) |
| **`1440×900 @ 125%`** (`1152×720`) | N/A | 7+1 (8.26) | 8+1 *(30.6% occ)* | 7+1 (7.94) | `111 px` · `520 px` (`72.2%`) · **8+1 (9.28)** · `53.1 px` | `14.0%` (`4/9`) | **`overlay`** (`780 px` drawer) |
| **`1920×1080 @ 125%`** (`1536×864`) | N/A | 10+1 (10.75) | 13+1 *(22.8% occ)* | 9+1 (9.85) | `111 px` · `664 px` (`76.9%`) · **12+1 (12.86)** · `49.5 px` | `8.2%` (`5/13`) | **`split`** (`508` \| `987` · `8+1→`**`6+1`** · **`0/10`**) |

*\*Default `harness=open` (`+30 px` top bar) flagship Browse rows: `1280×720` = **8+0** (`9.19`), `1440×900` = **12+1** (`12.89`), `1728×1117` = **17+1** (`17.48`), `1920×1080` = **16+1** (`16.73`), `1024×576` = **4+1** (`5.35`), `1152×720` = **7+1** (`8.71`), `1536×864` = **11+1** (`12.25`). Tiny `lattr` occlusion shift on `1728`/`1920`/`1152`/`1536` reflects the wider, clearer `Last 14 days (default) ▾` pill.*

### Re-Evaluation: **`1280×720` Split View** Post-V3.2.1 (`canvas = 1246 px`, `L = 423 px | R = 822 px`)
Visually inspected in [`v32_1280x720_split_p3.png`](./screenshots-v32/v32_1280x720_split_p3.png) vs [`v32_1440x900_split_p3.png`](./screenshots-v32/v32_1440x900_split_p3.png):
- **Differentiating tag legibility (`DEF-V32-005` fixed):** Moving `L` and `C` micro-tags onto their own dedicated compact bottom row eliminated truncation across **every single Split viewport** (`0 / 10` Case tags truncated at `1280`, `1440`, `1536`, `1728`, `1920`!). On `1280×720`, `L instrument_type:EQUITY` + `C priority:p2` / `p0` / `p1` and purple `2× ID` badges all read crisply in full.
- **Sticky Inspector footer (`DEF-V32-005` fixed):** Hiding `.hyb-kbd-hint` at narrow Split width compressed `.insp-sticky-foot` from a 2-line `~62 px` bar to a **single crisp `41 px` row** at both `1280×720` and `1440×900` *(measured via direct Chrome probe on `.insp-sticky-foot`; note `verify_v32.mjs` logged `inspectorFooterHeightPx: null` due to looking for `.hyb-insp-foot`)*, leaving full breathing room for `Open item in ReportPortal ↗`, `Open launch #4313 in RP ↗`, and `Dashboard context unchanged (Anchor #4235)`. (Keyboard hints remain visible in wide `Expand` mode — confirmed in [`v32_1440x900_expand_longlog.png`](./screenshots-v32/v32_1440x900_expand_longlog.png).)
- **Honest trade-off disclosed:** The dedicated tag row makes Split list rows slightly taller, reducing visible full Split rows from `5+1 → 4+1` (`1280×720`), `8+1 → 6+1` (`1440×900`), and `12+1 → 9+1` (`1728×1117`, `1920×1080`). That is a **worthwhile clarity win** — reading unclipped `priority:p0/p1/p2` and `2× ID` directly beats hiding tag values behind ellipses. `1280×720` Split View is now genuinely comfortable.

---

## 3. All 12 Prioritized User Workflows Matrix (`V3.2 → V3.2.1`)

*(Mock dataset capacity disclosure: `clearing` = `324` rows / `28` launches, flagship `138` FAILED, simulated `upperBound = 148`; `payments-api` = `154` rows / `23` launches, Path D cap `18 of 21`, `72` FAILED. Mock coverage labels `200/540` are simulated labels, not 540 generated launches.)*

| # | Workflow | Linked QA ID(s) | V3.2 | **V3.2.1** | Measured Evidence / Notes |
|---:|---|---|---:|---:|---|
| **1** | Combined Launch (`lattr`) + Case (`iattr`) search, 0 queries editing, draft cues, P1 `upper_bound` | `TC-UX-003/004/005`, `TC-TAG-003`, `TC-PAGE-005` | FAIL | **PASS** | `0` queries while editing; dashed chips + dirty indicator; inline clear `×`; `#4316` trap `0` leak; window pill **`"Last 14 days (default) ▾"`**; `fte-summary` renders **`"Showing 1–50 · at most 148 matches (20 launches)"`** + `fte-coverage-badge` **`"Up to 148 (verifying)"`** (`0` `[object Object]`). |
| **2** | Browse multiple pages (`P1→P2→P3`), `25/50/100` sizes, `DIV-01` gated sorts | `TC-PAGE-001`, `TC-FUNC-010` | PASS | **PASS** | `25`, `100`, `50` rows exact; P2 (`2`), P3 (`38` rows, `Showing 101–138 of 138`, `acc='exact'`); `1/5` sorts enabled (`startTime_desc`). |
| **3** | Investigate **3 consecutive Page 3 executions** (`clearing`, `harness=collapsed`) | `TC-UX-005`, `TC-IDENT-001/006` | PASS | **PASS** | 3 distinct physical `(project, launchId, itemId)` records (`91110`, `91111`, `91113`) opened & verified; zero substitution. |
| **4** | Continuous record navigation (Split click, `Prev/Next`, `J`/`K`, `Alt+↑/↓`, input guard) | `TC-UX-005/009` | PASS | **PASS** | Direct click, buttons, `J`/`K`, `Alt+↑/↓` all stepped `91110 ↔ 91111`; typing `jke` inside `fte-query-input` stayed in input without stepping/expanding. |
| **5** | Return to original context (`Back`, `Alt+←`, `Esc`) + `Dashboard preserved` popover | `TC-UX-005/007/009` | PASS | **PASS** | **All 6 invariants 3/3**: applied filters, uncommitted draft, sort/pageSize, Page `3`, **`Δ 0 px` scrollTop** (`440`), exact `activeElement`, zero re-fetch, Dashboard frozen. Clickable `fte-context-strip` popover verified. |
| **6** | Long evidence (`22`-line traces), `Wrap/No wrap`, `Copy`, `Expand` 2-col (`E`), `Esc` layers | `TC-UX-008/009` | PASS | **PASS** | `22` lines on `#4301/#91001` & P3 `#4314/#91102`; `No wrap` scrolled `293 px` strictly inside log box (`hasOverflowXClass: true`, visible right-edge fade cue, `0 px` doc ovf); `Copy`→`Copied`; `E` opened 2-col `Expand`, hid Bands 2–3, showed `Unapplied draft kept`; `Esc` stepped `Expand→Split→Browse`; reopening returned to `split`. |
| **7** | Complex filters (`heavy` 13 chips) at `1280`, `1440`, `1152`, `zh-TW` | `TC-UX-001/004`, `TC-TAG-001..003` | PASS | **PASS** | Header locked at **`111 px`** (`b3=34 px`) in all 4 cases (`+9`, `+7`, `+9`, `+7 項 ▾`); dashed amber border when hidden draft added; grouped popover worked cleanly. |
| **8** | Distinguish identical names/`testCaseId`s (`rankDifferentiatingTags` + `2× ID` + case-sensitive) | `TC-IDENT-001/003`, `TC-FUNC-005`, `TC-UX-008` | FAIL | **PASS** | Constant `cycle_id`/`component` folded; differentiating tags surfaced in table & split; `heavy` OR promoted `env:sit`; `TC-SET-0412` (`14`) vs `tc-set-0412` (`3`) exact; **`2× ID` badges verified in BOTH Browse (`5` flagship, `2` on `4301::TC-SET-0412`) AND Split (`5` flagship, `2` on `4301::TC-SET-0412`)**. |
| **9** | Independent & shared (`#4301`) launches + `HYB-07` strict current-page siblings | `TC-IDENT-001/006`, `TC-UX-010` | PASS | **PASS** | `Shared launch` badge visible; `fte-page-siblings` shows explicit `"On this page only"` notice; clicking unavailable sibling `#91106` rendered inline `fte-inspector-step-error` (still `#91103`); `#91104` jumped cleanly; unique row showed `fte-preview-notice`. |
| **10** | Unavailable targets (`106/109/112`) + stepper skip + errors (`409/429/410/504/502`, `AUD-34/35`, cancel, excluded) | `TC-UX-010/011`, `TC-STRAT-003/004/008`, `TC-OPS-001/004/005` | PASS\* | **PASS** | All 3 row alerts + stepper `108→109→110→109→108` skip; `409 mod` opt-in & distinct `409 del`; **`partial_cap`** (`"Showing 1–50 · at most 148 matches (newest 200 of 540 launches)"`, `upper_bound=148`) vs **`partial_launch_fail`** (`"Showing 1–50 · total unknown (newest 12 of 20 launches)"`, badge `"Partial coverage (incomplete)"`, `total=null`, `ub=null` — `AUD-34`); `429/410/504/502` preserved 50 rows; slow cancel dropped stale response; `AUD-35` `invalid_time_range`; `#3812/#4298/#4295/#4294` excluded. |
| **11** | Keyboard nav, focus trap, `inert`, `/` inside sheet, 5-layer `Esc`, trigger return, 0 re-anim | `TC-UX-002/009` | FAIL | **PASS** | `?view=dashboard` (`harness=open`): `hasPjRootWrapper: true`, `btnTop: 86`, `blockedByTopbar: false`, both `#pj-global-search` & `pj-open-cross-search-btn` clickable; when open, `.pj-root` carries **`inert` + `aria-hidden="true"`**; Tab trap `0` escapes; `/` in sheet; `0` re-played animations; `Enter`/`Space`; 5-layer `Esc`; exact trigger return `pj-open-cross-search-btn`. |
| **12** | Project switch (`clearing ↔ payments-api`) + `403` revocation | `TC-AUTH-004/005`, `TC-UX-006`, `TC-STRAT-011/012` | PASS | **PASS** | Instant wipe of results/draft/detail; generic flat tags (`region:`, `endpoint:`, `webhook`), zero clearing terms; Path D **`"72 matching executions in newest 18 of 21 launches"`** + `Exact within bounds` + `Bounded · newest 18 launches` + `2× ID` on `PAY-WH-019`; Page 3 @ `25/page` = `22` rows; `403` wiped results & detail to `fte-access-revoked`. |

### Verified Localized Summary & Coverage Badges (`12 / 12` PASS)
- **`en` (`en-GB`):** `"Showing 1–50 · at most 148 matches (20 launches)"` · badge `"Up to 148 (verifying)"`
- **`zh-CN` (`zh-CN`):** `"第 1–50 条 · 最多 148 条匹配（20 次运行）"` · badge `"最多 148 条（核验中）"`
- **`zh-TW` (`zh-HK`):** `"第 1–50 條 · 最多 148 條符合（20 次運行）"` · badge `"最多 148 條（核驗中）"`

---

## 4. Qualitative 10-Dimension Design Acceptance Scorecard (`V3.2 → V3.2.1`)

*(Independent `1–5` scale: `5 = exemplary production craft`, `4 = strong, minor polish`, `3 = usable with noticeable friction`, `2 = impaired by bug`, `1 = broken`.)*

| # | Dimension | V3.2 | **V3.2.1** | Candid Critique (Grounded in Fresh V3.2.1 Screenshot Review) |
|---:|---|:---:|:---:|---|
| 1 | **Search efficiency** | `4.5 / 5` | **`4.7 / 5`** | Joined mode+query bar with inline clear `×`, explicit submit, zero query churn, amber diff cues, and now transparent **`Last 14 days (default) ▾`** / **`最近 14 日（預設） ▾`** window pill label (`DEF-V32-007`). |
| 2 | **Visual cohesion** | `4.8 / 5` | **`4.9 / 5`** | Single floating sheet, crisp `1px` Split hairline, clean Light & Dark `zh-TW` editorial slate palettes, real summary + high-contrast coverage pills, and no jarring blue focus box on `?detail=open` `<h2>` ([`v32_dark_zhTW_split_1440.png`](./screenshots-v32/v32_dark_zhTW_split_1440.png)). |
| 3 | **Cognitive load** | `4.6 / 5` | **`4.7 / 5`** | `111 px` bounded header, single-line `34 px` Band 3 with `+N more ▾` grouped popover under 13–14 chips, calm subordinate framing over the dimmed Dashboard rim. |
| 4 | **Results usability** | `2.5 / 5` | **`4.8 / 5`** | **+2.3 jump!** Real summary counts + `Up to 148 (verifying)` / `Exact within bounds` / `Bounded · newest 18` badges + purple `2× ID` duplicate badges in **both** Browse and Split ([`v32_1440x900_browse.png`](./screenshots-v32/v32_1440x900_browse.png), [`v32_payments_pathd_1440.png`](./screenshots-v32/v32_payments_pathd_1440.png)). |
| 5 | **Investigation efficiency** | `4.8 / 5` | **`4.9 / 5`** | Continuous side-by-side Split + direct row click + `J`/`K`/`Alt+↑↓` + inline unavailable alert with `Skip →` + crisp `41 px` single-line sticky footer + instant `Expand` (`E`) returning cleanly to Split. |
| 6 | **Evidence readability** | `4.8 / 5` | **`4.9 / 5`** | IDE-grade 22-line dark log box (`11.55:1` `#1b2a3a` header, `13.04–15.42:1` body), matched-tag `✓` rings, retry breakdown, and subtle visible right-edge fade mask on overflowing `No wrap` lines ([`v32_1440x900_expand_longlog.png`](./screenshots-v32/v32_1440x900_expand_longlog.png)). |
| 7 | **Context continuity** | `4.8 / 5` | **`4.9 / 5`** | Clickable `Dashboard preserved · #4235` snapshot popover + `Unapplied draft kept` badge inside `Expand` + exact `Δ 0 px` 6-point return + live dynamic resize continuity (`split↔overlay`). |
| 8 | **Responsive quality** | `4.3 / 5` | **`4.6 / 5`** | `0 px` overflow everywhere; `0/10` truncated `C` tags at `1280×720` via dedicated micro-tag row (`4+1` rows, `41 px` sticky footer). Tiny `-0.4` left only for slightly ellipsized `(20 launch…` parenthetical inside narrow Split subbar (`DEF-V32-009`). |
| 9 | **Product consistency** | `4.7 / 5` | **`4.8 / 5`** | Faithful `v0.5.7` Precision Editorial Slate palette, native `en-GB`/`zh-CN`/`zh-HK` register, domain-neutral `payments-api` Path D support, clean unobstructed Dashboard entry ([`v32_dashboard_harness_open_1440.png`](./screenshots-v32/v32_dashboard_harness_open_1440.png)). |
| 10 | **Technical integrity** | `2.5 / 5` | **`4.8 / 5`** | **+2.3 jump!** Zero console/page/HTTP/external errors, `inert` + `aria-hidden="true"` restored on `.pj-root`, `fte-inspector-identity` hook added, `0` re-played animations, backward-compatible V3.1 `option-a/b/c` (`3/3` pass). |

---

## 5. Full Defect Audit Trail (`V3.2 → V3.2.1`: `DEF-V32-001..009`)

| ID | Sev | Scope / QA ID(s) | Original V3.2 Finding | **V3.2.1 Status** | Verified V3.2.1 Evidence & Screenshot |
|---|---|---|---|---|---|
| **DEF-V32-001** | **P0** | All viewports/locales · `TC-PAGE-005`, `TC-STRAT-008/012`, `TC-UX-005/011` | Literal `[object Object]` replaced every summary line & omitted `fte-coverage-badge` (`V3.renderSummaryText` returns `{ text, badgeHtml }`). | **`VERIFIED_FIXED`** | **`0`** `[object Object]` across Browse, Split, `partial_cap`, `partial_launch_fail`, `payments-api` Path D, and **12/12** locale/theme/density runs. `fte-coverage-badge` mounts with `8.08:1` (Light) / `6.78:1` (Dark) contrast. Shots: [`v32_1440x900_browse.png`](./screenshots-v32/v32_1440x900_browse.png), [`v32_payments_pathd_1440.png`](./screenshots-v32/v32_payments_pathd_1440.png), [`v32_dark_zhTW_split_1440.png`](./screenshots-v32/v32_dark_zhTW_split_1440.png). |
| **DEF-V32-002** | **P1** | Browse & Split · `TC-IDENT-001`, `TC-UX-008` | Same-launch `2× ID` badge never rendered (`|` vs `::` key mismatch in `dupTcidMap`; omitted from Split rows). | **`VERIFIED_FIXED`** | `dupBadgeCount: 5` (Browse) & `splitDupBadges: 5` (Split) on flagship P1; **`tcid4301DupBrowse: 2` & `tcid4301DupSplit: 2`** on `4301::TC-SET-0412`; also visible on P3 `TC-MRG-0244` & `payments-api` `PAY-WH-019`. Shots: [`v32_1440x900_browse.png`](./screenshots-v32/v32_1440x900_browse.png), [`v32_1440x900_split_p3.png`](./screenshots-v32/v32_1440x900_split_p3.png), [`v32_dark_zhTW_split_1440.png`](./screenshots-v32/v32_dark_zhTW_split_1440.png), [`v32_payments_pathd_1440.png`](./screenshots-v32/v32_payments_pathd_1440.png). |
| **DEF-V32-003** | **P1** | `?view=dashboard` (`harness=open`) · `TC-UX-001/002` | Sticky `.pj-topbar` overlapped `#pj-global-search` & `pj-open-cross-search-btn` (missing `<div class="pj-root">` wrapper). | **`VERIFIED_FIXED`** | `hasPjRootWrapper: true`, `btnTop: 86` (was `56`), `blockedByTopbar: false`, `dashSearchClickable: true`, `dashSplitClickable: true`. Shot: [`v32_dashboard_harness_open_1440.png`](./screenshots-v32/v32_dashboard_harness_open_1440.png). |
| **DEF-V32-004** | **P1** *(A11y)* | Search dialog open · `TC-UX-009` | Background Dashboard lacked `inert` & `aria-hidden="true"` when modal dialog was open. | **`VERIFIED_FIXED`** | `hasPjRoot: true`, `bgInert: true`, `bgAriaHidden: true`, `role="dialog"`, `aria-modal="true"`, Tab trap `0` escapes fwd/back (`metrics-v32.json → workflows.wf11_keyboardAndFocus.aria`). |
| **DEF-V32-005** | **P2** | `1280×720` Split (`L=423 px`) · `TC-UX-001/003/005` | Left Split-list truncated `C priority:…` values on `4/6` visible rows; sticky Inspector footer wrapped to 2 lines (`~62 px`). | **`VERIFIED_FIXED`** | Dedicated micro-tag row gives **`0 / 10`** truncated `C` tags across all 5 Split viewports (`1280`, `1440`, `1536`, `1728`, `1920`). Direct Chrome probe confirms `.insp-sticky-foot` height = **`41 px`** (1 crisp line) at `1280×720` & `1440×900` (`.hyb-kbd-hint` hidden in Split, visible in `Expand`). Trade-off: Split visible rows `5+1→4+1` (`1280`), `8+1→6+1` (`1440`), `12+1→9+1` (`1728/1920`). Shot: [`v32_1280x720_split_p3.png`](./screenshots-v32/v32_1280x720_split_p3.png). |
| **DEF-V32-006** | **P3** | Hub (`index.html`) standalone · `TC-UX-001` | Relative `../design/V32_DESIGN_SPEC.md` & `../design/V3_DESIGN_EXPLORATION.md` return `404` when serving `prototype/` as HTTP root *(work under `file://` or serving parent `output/find-test-executions-v3/`)*. | **`STILL_OPEN`** *(expected P3 packaging note)* | `23 / 23` prototype links HTTP `200`; `2` parent-relative `.md` doc links return `404` under `prototype/` HTTP root (`metrics-v32.json → hub.failedLinks`). Non-blocking. |
| **DEF-V32-007** | **P3** | Header & Log box · `TC-UX-004`, `TC-FUNC-001` | Default window pill hid 14-day default (`Launch date range ▾`); `No wrap` log box lacked subtle right-edge horizontal overflow fade cue. | **`VERIFIED_FIXED`** | Pill reads **`"Last 14 days (default) ▾"`** (`最近 14 日（預設） ▾` in `zh-TW`); `No wrap` sets **`hasOverflowXClass: true`** with visually confirmed subtle right-edge dark fade mask. Shots: [`v32_1440x900_browse.png`](./screenshots-v32/v32_1440x900_browse.png), [`v32_dark_zhTW_split_1440.png`](./screenshots-v32/v32_dark_zhTW_split_1440.png), [`v32_1440x900_expand_longlog.png`](./screenshots-v32/v32_1440x900_expand_longlog.png). |
| **DEF-V32-008** | **P3** | `?detail=open` & QA hook · `TC-UX-009` | Heavy blue focus outline on programmatic `<h2 tabindex="-1">` boot; omitted `data-testid="fte-inspector-identity"`. | **`VERIFIED_FIXED`** | `h2BoxShadowOnBoot: "none"` on all 7 detail viewports (visually clean title); `hasIdentityTestId: true` across all 7 viewports. Shots: [`v32_1280x720_split_p3.png`](./screenshots-v32/v32_1280x720_split_p3.png), [`v32_1440x900_split_p3.png`](./screenshots-v32/v32_1440x900_split_p3.png). |
| **DEF-V32-009** | **P3** *(NEW — cosmetic)* | Split left-rail subbar (`1280×720`, `1440×900`, `zh-TW`) · `TC-UX-001` | *(Newly visible now that real summary text replaced `[object Object]`!)* Inside the narrow Split left-rail subbar (`423 px` / `476 px`), inner `.hyb-summary-txt.num` trails off with CSS ellipsis on the `(20 launches)` parenthetical before `Exact count` / `Up to 148` badge. Core counts, badge, and `Sort` (`116 px`) remain 100% readable. | **`OPEN` *(P3 cosmetic)*** | Direct Chrome probe: `1280×720` `scrollWidth=264 > clientWidth=206` (`Showing 101–138 · 138 matched (…`); `1440×900` `264 > 259` (`… (20 launch…`); `zh-TW` `第 1–50 條 · 最多 148 條符合（20 次…`. *(Outer `fte-summary` reported `sumTruncated: false` in script; caught via visual inspection.)* Optional production polish: use compact split copy (`101–138 / 138`) + `title` tooltip. |

---

## 6. V3.1 Backward-Compatibility Regression Smoke Summary (V3.2.1 Run)

All three untouched V3.1 prototypes (`option-a`, `option-b`, `option-c` — mtimes unchanged from `Dec 5 22:25–22:28`) passed cleanly against the updated `shared-engine.js` (`Dec 6 10:24`), `shared-data.js`, and `shared-i18n.js` at `1440×900` (`harness=collapsed`):

| Prototype | Flagship Rows | Detail Open & Return | Page 2 Nav | New Console/Page Errors | Result |
|---|---:|:---:|:---:|---:|:---:|
| `option-a-workspace-sheet.html` | `50` | PASS | PASS | `0` | **PASS** |
| `option-b-split-drawer.html` | `50` | PASS | PASS | `0` | **PASS** |
| `option-c-command-focus.html` | `50` | PASS | PASS | `0` | **PASS** |

---

## 7. Next Action Recommendation

1. **Ready for Checkpoint 1 Round 2 Human Acceptance Review:** Present **`option-hybrid-final.html`** (V3.2.1) alongside `UX_VERIFICATION_V32.md` to the initiating user for explicit sign-off (`0` open `P0`/`P1`/`P2` defects).
2. **Optional minor polish during implementation (non-blocking `P3`):**
   - `DEF-V32-009`: Use a compact Split-subbar summary string (e.g. `101–138 of 138` + `title` tooltip) so `(20 launches)` never ellipsizes at `1280–1440 px`.
   - `DEF-V32-006`: Serve parent folder `output/find-test-executions-v3/` when previewing Hub doc links over HTTP.
3. Keep all offline-boundary staging checks (`TC-STG-001..006`: live VoiceOver/NVDA, physical Retina `Cmd+` zoom, real BFF/RP 5.15.6 non-admin RBAC, PostgreSQL query cancellation & soak latency) scheduled post-implementation once Checkpoint 1 is approved.
