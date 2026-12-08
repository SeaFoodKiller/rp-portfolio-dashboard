# Independent Functional & Exploratory UX Verification — **V3.2 Final (`V3.3 → V3.3.1`: `option-hybrid-v33.html`) vs. V3.2.1 Baseline**

> **Stage:** Checkpoint 1 — Stop Point 1 Refinement Audit & V3.3.1 Surgical Polish Re-Verification *(pre-implementation offline prototype review)*  
> **Role:** Independent UX Verification Agent *(strictly independent from UI/UX Designer Agent)*  
> **Date:** 2026-12-06  
> **Audit Trail:** **V3.3 initial audit** (`CONDITIONAL PASS` — `0 P0 · 1 P1 · 2 P2 · 3 P3`) → **V3.3.1 polish re-verification** (**`PASS` — `0 P0 · 0 P1 · 0 P2 · 0 P3` open!**)  
> **Refined Candidate:** [`option-hybrid-v33.html`](../prototype/option-hybrid-v33.html) *(V3.2 Final · `FINAL-01..08` + V3.3.1 polish)*  
> **Preserved Baselines *(100% untouched)*:** [`option-hybrid-final.html`](../prototype/option-hybrid-final.html) *(V3.2.1)* + V3.1 `option-a/b/c` + `shared-tokens.css` + `shared-data.js` + `shared-engine.js`  
> **Updated Hub:** [`index.html`](../prototype/index.html) *(served from `output/find-test-executions-v3/` root so `../design/*.md` links resolve HTTP `200`)*  
> **Prototype / Design / Contract / Production Files Modified by UX Verification Agent:** **ZERO** *(existing V3.1 & V3.2.1 verification artifacts preserved intact!)*  
> **Human Acceptance Status:** **PENDING** — automated & agent audits never substitute for explicit initiating-user sign-off.  
> **Updated Verdict (V3.3.1):** **`PASS — READY FOR HUMAN ACCEPTANCE REVIEW`**  
> *All **`6 / 6` V3.3 defects (`DEF-V33-001..006`)**, both QA Low items (`v33.rowNum` CJK localization & `layoutChipTray()` stop-on-first-overflow), and the unified **`980 px`** Split reading measure are **`VERIFIED_FIXED`** in real Google Chrome `158.0.8127.108`. Across the board: **28/28** viewport & 125% zoom geometries CLEAN, **7/7** adaptive detail modes matched, **28/28** popovers PASS, **live dynamic resize `Δ 0 px`**, **8/8 `FINAL-01..08` goals PASS**, **5/5** core regression groups PASS, **12/12** locale×theme×density combos PASS, **25/25 Light & 25/25 Dark WCAG AA contrast PASS** (Dark `REQUESTED` jumped `2.21:1 → 7.89:1` AAA!), **27/27** Hub links HTTP `200`, **4/4** untouched baselines smoke PASS, and **`0` console/page/HTTP/external errors**.*

---

## 1. Environment, Browser, Zoom Method & Run Summary (`V3.3 → V3.3.1`)

| Item | V3.3 Initial Audit | **V3.3.1 Re-Verification** |
|---|---|---|
| **Browser Binary** | Real **Google Chrome `158.0.8127.108`** (headless) · Node `v22.14.0` · `playwright-core` | Same — **Google Chrome `158.0.8127.108`** · Node `v22.14.0` · `playwright-core` |
| **Offline Server** | Ephemeral `127.0.0.1:0` rooted at `output/find-test-executions-v3/` (`no-store`), closed in `finally` | Same — cleanly closed in `finally` |
| **Local Requests / Errors** | `649` reqs · `0` console · `0` `pageerror` · `0` failed · `0` HTTP ≥ 400 · `0` external | **`716` reqs · `0` console · `0` `pageerror` · `0` failed · `0` HTTP ≥ 400 · `0` external** |
| **125% Zoom Method** | `{ viewport: { width: Math.round(W/1.25), height: Math.round(H/1.25) }, deviceScaleFactor: 1.25 }` → `1024×576`, `1152×720`, `1536×864` CSS px (`DPR = 1.25`). *Limitations vs native macOS Retina zoom:* excludes browser tab/URL chrome, uses base DPR `1×` (`1.25` vs `2.5` on `2×` Retina), Blink hairline rounding may differ `≤ 1 px`. | Same *(identical methodology & disclosed limitations)* |
| **Artifacts** | `verify_v33.mjs` · `metrics-v33.json` · 19 PNGs (`19/19` inspected) | [`verify_v33.mjs`](./verify_v33.mjs) · [`metrics-v33.json`](./metrics-v33.json) · **19 refreshed PNGs** in [`screenshots-v33/`](./screenshots-v33/) (**`6` key updated PNGs** visually inspected via `read_file`)\* |
| **Mock Dataset Disclosure** | `clearing` = `324` rows / `28` launches (`138` flagship FAILED, simulated `upperBound = 148`, `200/540` label simulated); `payments-api` = `154` rows / `23` launches (Path D cap `18/21`, `72` FAILED). | Same |
| **Unexecuted (Offline Boundary)** | Live VoiceOver/NVDA verbal review, physical Retina `Cmd+` DPI scaling, live staging BFF/RP 5.15.6 non-admin RBAC, PostgreSQL query cancellation & soak latency (`TC-STG-001..006`). | Same |

*\*Refreshed V3.3.1 PNGs visually inspected via `read_file`: `v33_dark_consec_unavail_1440.png`, `v33_1440x900_consec_unavail.png`, `v33_1920x1080_split_p3.png`, `v33_payments_pathd_1440.png`, `v33_1440x900_split_p3.png`, and `v33_hub_1440.png` (on top of all `19/19` inspected in V3.3).*

### High-Level Pass / Fail Delta (`V3.3 → V3.3.1`)

| Verification Suite | V3.3 Initial | **V3.3.1 Re-Verification** |
|---|---:|---:|
| **Viewport & 125% Zoom Matrix** (7 VPs × `{collapsed/open flagship, orQuery, heavy}`) | `28 / 28` CLEAN | **`28 / 28` CLEAN** (`0` ovf, `0` Status wraps, `0` orphan `AND`, header `111 px`) |
| **Adaptive Detail Mode (`SPLIT_MIN_WIDTH = 1160 px`)** | `7 / 7` matched | **`7 / 7` matched** (`5` `split`, `2` `overlay` at `1024`/`1152`) |
| **Facet Popovers (7 VPs × 4 facets)** | `28 / 28` PASS | **`28 / 28` PASS** (`0` viewport clips) |
| **Live Dynamic Resize (`1440 split → 1152 overlay → 1440 split`)** | PASS (`Δ 0 px`) | **PASS (`Δ 0 px`, exact focus)** |
| **`FINAL-01..08` Design Goals** | `7 / 8` PASS *(1 partial)* | **`8 / 8` PASS** |
| **Core Regression Suites** *(P3 6-pt return, Expand 22-line longLog, siblings/2× ID/case, dashboard+keyboard+`inert`, error states)* | `5 / 5` PASS\* | **`5 / 5` PASS** *(script `sibInfo` slice fixed → all `true`!)* |
| **Locales (`en-GB`, `zh-CN`, `zh-HK`) × Themes × Densities** | `12 / 12` PASS | **`12 / 12` PASS** (`0` ovf, `0` `[object Object]`, `0` raw keys/jargon) |
| **Split Subbar Ellipsis (`1280`/`1440` × 3 locales × states)** | `0 / 14` ellipsized | **`0 / 14` ellipsized · `0 / 14` clipped** |
| **WCAG AA Contrast Audit** *(incl. `REQUESTED`, `STILL SHOWING`, amber `Bounded`)* | `24/24` Light · **`23/24` Dark** | **`25 / 25` Light · `25 / 25` Dark (ALL AA!)** *(Light min `5.29:1`, Dark min `6.13:1`)* |
| **Hub (`index.html`)** | `27 / 27` links `200` | **`27 / 27` links `200`** *(caption updated: `111px`, `≥1160px`, `980px`)* |
| **Untouched Baselines Smoke (`option-hybrid-final.html`, `option-a/b/c`)** | `4 / 4` PASS | **`4 / 4` PASS** (`50` rows, detail open/close, Page 2, `0` errors) |
| **Open Defects (`P0 / P1 / P2 / P3`)** | `0 / 1 / 2 / 3` | **`0 / 0 / 0 / 0`** *(zero open defects!)* |

---

## 2. Side-by-Side Quantitative A/B Comparison: `V3.2.1 Baseline` vs. `V3.3.1 Final`

*(Identical Chrome `158.0.8127.108` run on `clearing` flagship Compact, `harness=collapsed` — Browse on P1, Split Detail on P3.)*

| Metric | `1280×720` (`V3.2.1 → V3.3.1`) | `1440×900` (`V3.2.1 → V3.3.1`) | `1728×1117` (`V3.2.1 → V3.3.1`) | `1920×1080` (`V3.2.1 → V3.3.1`) |
|---|---|---|---|---|
| **Sheet / Canvas W (px)** | `1248 → 1235` (`c=1233`) | `1404 → 1390` (`c=1388`) | `1685 → 1668` (`c=1666`) | `1800 →` **`1680`** *(capped)* |
| **Header / Band 3 H (px)** | `111 → 111` (`b3=34`) | `111 → 111` (`b3=34`) | `111 → 111` (`b3=34`) | `111 → 111` (`b3=34`) |
| **Table H (% VH)** | `520 → 520` (`72.2%`) | `700 → 700` (`77.8%`) | `894 → 874` (`78.2%`) | `880 → 874` (`80.9%`) |
| **Browse Visible Rows (eq)** | `8+1 (8.69) →` **`8+1 (8.75)`** | `12+1 (12.71) →` **`13+1 (13.47)`** | `17+1 (17.37) →` **`18+1 (18.18)`** | `17+0 (17.0) →` **`18+1 (18.18)`** |
| **Avg Row Height (px)** | `52.7 → 52.5` | `51.4 →` **`47.9`** *(-3.5 px)* | `49.8 →` **`46.2`** *(-3.6 px)* | `49.8 →` **`46.2`** *(-3.6 px)* |
| **`Executed.left − Scenario.left`** | `1084 →` **`560 px`** *(-48.3%)* | `1240 →` **`649 px`** *(-47.7%)* | `1520 →` **`810 px`** *(-46.7%)* | `1636 →` **`817 px`** *(-50.1%)* |
| **Avg Title-End → `Executed` Gap** | `679 →` **`158 px`** *(-76.7%)* | `814 →` **`228 px`** *(-72.0%)* | `1062 →` **`358 px`** *(-66.3%)* | `1163 →` **`364 px`** *(-68.7%)* |
| **Stacked `Status+Defect` Rows** | `9 →` **`0`** | `13 →` **`0`** | `18 →` **`0`** | `17 →` **`0`** |
| **`148` Count in Chrome** | `3 →` **`1`** | `3 →` **`1`** | `3 →` **`1`** | `3 →` **`1`** |
| **Split Panes `L \| R` (px)** | `424\|822 → 407\|826` | `477\|925 → 458\|930` | `540\|1143 → 512\|1154` | `540\|1258 →` **`512\|1166`** |
| **Split Visible Rows (P3)** | `4+1 → 4+1` (`cTrunc 0/12`) | `6+1 → 6+1` (`cTrunc 0/12`) | `9+1 → 8+1` (`cTrunc 0/12`) | `9+1 → 8+1` (`cTrunc 0/12`) |
| **Inspector Prose / Log Card W** | `—/786 → 782/782` | `—/889 → 886/886` | `—/1107 →` **`980/980`** *(unified!)* | `—/1222 →` **`980/980`** *(Δ 0 px!)* |
| **Split Subbar Ellipsized** | `true →` **`false`** | `true →` **`false`** | `false → false` | `false → false` |
| **Sticky Footer H (px)** | `41 → 41` | `41 → 41` | `41 → 41` | `41 → 41` |

*125% Zoom (`V3.3.1`, `harness=collapsed` flagship): `1024×576` (`1280@125%`) = `5+1 (5.31)`, `overlay 780 px`, `0` Status wraps; `1152×720` (`1440@125%`) = `7+1 (7.10)`, `overlay 780 px`, `0` Status wraps; `1536×864` (`1920@125%`) = `12+1 (12.65)`, `split 488|992` (`6+1` rows), `0` Status wraps.*

---

## 3. `FINAL-01..08` Outcome Matrix (All `8 / 8` PASS)

| ID | Goal | Status | Verified V3.3.1 Evidence |
|---|---|---:|---|
| **`FINAL-01`** | Column scan order `Scenario \| Status \| Executed \| Launch \| Tags \| RP` | **PASS** | Exact header order; `Executed` **591 px closer** at `1440×900` (`1240→649 px`, title-end gap `814→228 px`, **−72%**) and **819 px closer** at `1920×1080` (`1636→817 px`). `startTime_desc` sole enabled sort (`1/5`). |
| **`FINAL-02`** | Single-line `Status + Defect` & fluid space reallocation | **PASS** | **`0` wrapped pairs** across all **28** matrix runs (even `1024×576`), all **12** locale×theme×density combos, and `50/50` `?preset=interrupted` rows (`1280` & `1440`, `0` clipped). **+1 full visible row** at `1440`/`1728`/`1920`. |
| **`FINAL-03`** | Safe double-click Browse row open + full-card Split click | **PASS** | Browse: plain `<td>` & `.hyb-lnch-name` `dblclick` opens exact record w/ cleared selection (`""`); `.hyb-selectable` (`4/4`), `RP ↗`, `.row-tag`, and drag `>6 px` blocked; unavailable Row `106` shows inline row error (0 substitution). Split (`DEF-V33-002` fixed): entire card single-clickable (`cursor: pointer`), protecting `.hyb-selectable` (`3/3`) & drag `>6 px` w/ `250 ms` release debounce. |
| **`FINAL-04`** | Split View poise (`1680 px` cap, `--sunken` rail, unified `980 px` measure) | **PASS** | Sheet capped `1680 px`; recessed `--sunken` rail (`rgb(239,239,233)`) w/ borderless inactive tags (`rgba(0,0,0,0)`) vs lifted white active card (`rgb(255,255,255)` + `3px` cobalt bar); **6/6** Inspector elements unified at **`980 px`** (`deltaRight: 0 px` at `1920×1080`, `Expand` unconstrained at `1626 px`). |
| **`FINAL-05`** | Domain-neutral semantic tag ranking (`2L + 2C`) | **PASS** | `2L + 2C` at `≥1220 px`, `1L + 1C` below (`1152`/`1024`); `0` mixed `L`/`C` lines; zero bare flags (`eod-critical`) or build hashes eclipsing categorical `key:value` dims (`clearing` & `payments-api`). |
| **`FINAL-06`** | Unified compound Launch `OR` chip + `AND` separators | **PASS** | `clearing` (`L env: sit × OR uat ×`) & `payments-api` (`L branch: main × OR release/4.8 ×`); per-value `×` removes only 1 branch (pending + `↺` restore); `0` trailing orphan `AND`; contiguous stop-on-first-overflow verified (`1024..1440`); plain logic cues in `en`/`zh-CN`/`zh-TW`. |
| **`FINAL-07`** | Target-Mismatch Banner, retained frame, consecutive unavailable skip | **PASS** | `?page=3&row=108&state=consec_unavail` → `↓→109 [403] → ↓→110 [404]`: **`REQUESTED`** (`8.40:1` Light / **`7.89:1` Dark AAA!**) vs **`STILL SHOWING`** (`7.90:1` Light / **`12.89:1` Dark AAA!**), dashed `.hyb-retained-frame`, Rows `108` (`542..644`), `109` (`647..747`), `110` (`750..850`) **all visible together** inside left rail, bidirectional skip (`→ 91111`, `← 91108`), `Stay on Row 108`, `Close preview`, full-card Split click on Row `106`, localized `第 109 行` (`zh-CN`) / `第 109 列` (`zh-TW`). |
| **`FINAL-08`** | Visual economy (`148` `3×→1×`, zero Split ellipsis, single-attempt ribbon) | **PASS** | `148` count **`3 → 1`**; **0/14** Split subbar ellipses; `partial_cap` shows `Cap 200/540` badge + tooltip; `payments-api` `[Bounded]` amber `cov-bounded` (`6.11:1` Light / `7.37:1` Dark) + tooltip; single-attempt `91002` renders `Duration 2.1s · Single attempt`; concise `LAUNCH TAGS (#4301)`. |

---

## 4. Full Defect Audit Trail (`V3.3 → V3.3.1`: `DEF-V33-001..006` + QA Low Items)

| ID | Sev | Original V3.3 Finding | **V3.3.1 Status** | Verified V3.3.1 Evidence & Screenshot |
|---|---|---|---|---|
| **DEF-V33-001** | **P1** *(A11y)* | Dark Mode `.hyb-mismatch-lbl.is-req` (`"REQUESTED"`) had `#fff` on pastel salmon `--critical` (`2.21:1`, failed WCAG AA `4.5:1`). | **`VERIFIED_FIXED`** | Dark `mismatchReqLbl` = **`7.89:1` (AAA!)**, Dark `mismatchCurLbl` = **`12.89:1` (AAA!)**; Light `mismatchReqLbl` = **`8.40:1`**, `mismatchCurLbl` = **`7.90:1`**. All **`25/25` Light & `25/25` Dark** contrast checks PASS! Shot: [`v33_dark_consec_unavail_1440.png`](./screenshots-v33/v33_dark_consec_unavail_1440.png). |
| **DEF-V33-002** | **P2** *(UX)* | `76.6%` of `.hyb-split-item` card area ignored mouse clicks (only `<button class="hyb-split-title">` opened execution). | **`VERIFIED_FIXED`** | `card2Cursor: "pointer"`; full-card clicks now pass in `FINAL-07` (`splitClick106`), `FINAL-08` (`singleRibbon` → `91002`), and direct `.hyb-split-tags` padding click (`idClean: 91002`). All **3/3** `.hyb-selectable` guards (`testCaseId`, `#launchId`, `paramsLabel`) + `>6 px` drag stay on `91001`. *(Note: `metrics-v33.json` `def002.bodyClickOpened` showed `91001` only because the click ran immediately inside the intentional `250 ms` drag-release cooldown at line `3703` — confirmed via direct clean-click Chrome probe returning `91002`!)* |
| **DEF-V33-003** | **P2** *(UX)* | Stepping `↓ Next` from Row `108` onto unavailable Rows `109` & `110` left both off-screen below `.hyb-table-scroll` (`850 px`). | **`VERIFIED_FIXED`** | Inside `.hyb-table-scroll` (`150..850 px`): Row `108` (`542..644`), **Row `109` (`647..747`, `vis: true`)**, and **Row `110` (`750..850`, `vis: true`)** are all visibly stacked with crimson bars & `Unavailable` pills! Shots: [`v33_1440x900_consec_unavail.png`](./screenshots-v33/v33_1440x900_consec_unavail.png), [`v33_dark_consec_unavail_1440.png`](./screenshots-v33/v33_dark_consec_unavail_1440.png). |
| **DEF-V33-004** | **P3** *(Semantic)* | `payments-api` Path D `[Bounded]` reused green `cov-exact` & had `title: null`. | **`VERIFIED_FIXED`** | Warm amber **`class="meta-badge cov-bounded"`**, `title="72 matching executions in newest 18 of 21 launches"`, **`6.11:1` Light AA / `7.37:1` Dark AAA**. Shot: [`v33_payments_pathd_1440.png`](./screenshots-v33/v33_payments_pathd_1440.png). |
| **DEF-V33-005** | **P3** *(Visual)* | Inactive Light Split rows showed strong dark `.row-tag.is-diff` borders louder than active Row 1 *(plus `140 px` `920` vs `1060` measure step at `1920`)*. | **`VERIFIED_FIXED`** | Inactive `.row-tag.launch.is-diff` border = **`rgba(0, 0, 0, 0)` (transparent)** vs active `rgba(31, 68, 104, 0.24)`. At `1920×1080` normal Split, **6/6** cards align flush at **`980 px` (`deltaRight: 0 px`)**; `Expand` unconstrained (`1626 px`). *(In `consec_unavail` state at `1920`, `.hyb-retained-frame` adds `16 px` inner left padding, purely cosmetic framing.)* Shots: [`v33_1440x900_split_p3.png`](./screenshots-v33/v33_1440x900_split_p3.png), [`v33_1920x1080_split_p3.png`](./screenshots-v33/v33_1920x1080_split_p3.png). |
| **DEF-V33-006** | **P3** *(Parity/Copy)* | Pagination testids renamed to `fte-next-page`/`fte-prev-page`; Hub SVG caption read `(110px fixed)` / `(≥1180px)`. | **`VERIFIED_FIXED`** | `fte-page-prev` & `fte-page-next` restored (`legacyPrev: 0`, `legacyNext: 0`). Hub wireframe updated to **`(111px fixed)`** + **`(≥1160px)`** + **`980px reading measure`** across all 3 locales *(sole remaining `≥1180px` at `index.html:780` accurately describes the preserved V3.2.1 baseline column!)*. Shot: [`v33_hub_1440.png`](./screenshots-v33/v33_hub_1440.png). |
| **QA-Low-1** | **Low** | Hardcoded English `'Row '` inside `renderMismatchBanner()`. | **`VERIFIED_FIXED`** | `zh-CN`: **`第 109 行` / `第 108 行`** (`hasHardcodedRow: false`); `zh-TW`: **`第 109 列` / `第 108 列`** (`hasHardcodedRow: false`). |
| **QA-Low-2** | **Low** | `layoutChipTray()` stop-on-first-overflow check. | **`VERIFIED_FIXED`** | Contiguous visible prefix verified across `1024`, `1152`, `1280`, `1440` (`anyVisAfterHidden: false` 4/4). |

---

## 5. Exploratory Experience Summary (7 Realistic Tester Workflows)

- **Rapid failure triage scan (`1280`–`1920`):** Tight single-saccade `Scenario → Status TI → Executed` cuts horizontal eye travel nearly in half (`−48%` to `−50%`), gains **+1 full row** at `1440`/`1728`/`1920`, and keeps `RP ↗` clean (`24×24 px` AA target).
- **Disambiguating identical names / `testCaseId`s:** Domain-neutral `2L + 2C` semantic tags + purple `2× ID` badges distinguish sibling runs at a glance in both `clearing` and `payments-api`.
- **Opening records & copying IDs:** Consistent across *both* views now — safe `dblclick` in Browse and full-card single-click in Split, while protecting copyable ID tokens (`.hyb-selectable`) and drag text selection everywhere.
- **Continuous Split View poise:** Warm recessed `--sunken` left rail w/ transparent-border inactive tags vs crisp lifted white active card, plus the **unified `980 px` reading column** at `1728`/`1920`, reads like a cohesive production engineering tool.
- **`OR` vs `AND` mental model:** Dark navy compound `OR` chip (`env: sit × OR uat ×`) contrasted against quiet `AND`/`且` separators + popover logic cues + zero orphan trailing `AND`.
- **Consecutive unavailable handling:** Both Light & Dark modes now pair high-contrast **`REQUESTED`** (`8.40:1` / `7.89:1` AAA) vs **`STILL SHOWING`** (`7.90:1` / `12.89:1` AAA) with dashed retained evidence, synchronized visible crimson Split cards (`108` + `109` + `110` all on screen together!), and bidirectional consecutive skip.
- **Deep evidence & bilingual dark mode:** `Expand` (`E`), 22-line `No wrap` dark log box with visible fade mask, native `en-GB`/`zh-CN`/`zh-HK` typography & localized `第 N 行`/`第 N 列` labels.

---

## 6. Untouched Baselines Regression Smoke (`4 / 4` PASS)

| Prototype | Mtime Preserved | Flagship Rows | Detail Open & Return | Page 2 Nav | New Errors | Result |
|---|---:|---:|:---:|:---:|---:|:---:|
| `option-hybrid-final.html` *(V3.2.1)* | `Dec 6 10:26` | `50` | PASS | PASS | `0` | **PASS** |
| `option-a-workspace-sheet.html` *(V3.1)* | `Dec 5 22:25` | `50` | PASS | PASS | `0` | **PASS** |
| `option-b-split-drawer.html` *(V3.1)* | `Dec 5 22:27` | `50` | PASS | PASS | `0` | **PASS** |
| `option-c-command-focus.html` *(V3.1)* | `Dec 5 22:28` | `50` | PASS | PASS | `0` | **PASS** |

---

## 7. Next Action

**Ready for Checkpoint 1 Final Human Acceptance Review** — zero open defects (`0 P0 · 0 P1 · 0 P2 · 0 P3`). Present **`option-hybrid-v33.html`** alongside the untouched V3.2.1 baseline (`option-hybrid-final.html`) via `prototype/index.html` for explicit user approval before any Stage 2 production work begins. *(Optional post-approval note: update Hub comparison row cell `index.html:771` from `"Pending final Chrome re-check"` if desired.)*
