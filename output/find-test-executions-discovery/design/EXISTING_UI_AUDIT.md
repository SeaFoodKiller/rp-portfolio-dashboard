# Existing UI Audit — Project Quality Intelligence Dashboard

> **Author:** Agent A — Senior Product Designer / UI/UX Specialist  
> **Phase:** Phase 1 — Discovery & Real UI Audit (Section 6 + Task Amendment)  
> **Verified Baseline:** `NickYin0125/rp-portfolio-dashboard` · branch `v1.1-product-craft` · commit `bfdc56bf9874` (`bfdc56b`) · `v0.5.7` (`rp-portfolio:0.5.7`) · ReportPortal `26.0.7` (`service-api:5.15.6`)  
> **Live Origin Audited:** `http://rp-2607.localhost:18080/portfolio/` (captured via headless `Chrome/158.0.8127.108`, `0` console errors, `0` page errors, `0` WCAG AA contrast failures, `0 px` horizontal document overflow)  
> **Date:** 2026-12-05

---

## 1. Visual Design System Identity

The existing Quality Intelligence Suite (`v1.1` / `v0.5.7`) implements a calm, high-trust **"Precision Editorial Slate"** visual language defined in [`tokens.css`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/tokens.css), [`base.css`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/base.css), and [`project.css`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/project.css). All Project Dashboard rules are strictly scoped under `.pj-root` / `.pj-*` to prevent CSS collisions with Portfolio Overview views.

**Core Visual Principles to Preserve:**
- **Warm editorial light canvas** (`#f6f6f3` `--bg`, `#ffffff` `--surface`, `#fafaf8` `--surface-2`, `#efefe9` `--sunken`) paired with an **obsidian-slate dark elevation ladder** (`#0b1017` `--bg`, `#111822` `--surface`, `#161f2c` `--surface-2`, `#1c2737` `--surface-3`).
- **Translucent hairlines** rather than heavy drop-shadows or saturated borders (`--line: rgb(21 35 52 / 0.095)` light; `rgb(218 232 248 / 0.095)` dark).
- **Color + shape + word redundancy** — status never relies on color alone (dot-led `.pj-pill`, diagonal hatches `.pj-mark.excluded` / `.pj-mark.ambiguous`, dashed borders for incomplete/missing identity).
- **Calm, authoritative typography** — `Geist Variable` sans + `Geist Mono Variable` tabular numbers (`font-variant-numeric: tabular-nums`), with `<html lang>` dynamically switching CJK fallbacks (`PingFang SC` for `zh-CN`, `PingFang HK` for `zh-HK` / `zh-TW`).
- **Dignified primary CTAs** — dark ink `#172638` in Light Mode and slate-cobalt `#2e5684` in Dark Mode (never neon blue/purple!).

---

## 2. Live Screenshot Evidence Inventory

All 7 screenshots were captured against live `rp-portfolio:0.5.7` and visually inspected to confirm complete rendering (zero loading skeletons, zero blank frames, zero auth secrets visible):

| Screenshot File | Viewport | Theme | Project / Route | Key Audit Observation |
|---|---|---|---|---|
| [`01_overview_clearing_light_1440.png`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/screenshots/01_overview_clearing_light_1440.png) | `1440×900` | Light | `clearing` Overview (`stream:ccd-regression-sit`) | Verified TopBar (`47px`), Context Ribbon (`51px`), 4-tab primary nav (`Overview`, `Failures 0`, `Compare`, `Stability & Timing 3`), dual-track timeline, signal strip. |
| [`02_failures_clearing_light_1440.png`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/screenshots/02_failures_clearing_light_1440.png) | `1440×900` | Light | `clearing` Failures (`stream:clearing-eod-batch-preprod`, `All (18)`) | Sticky `214px` facet rail (`Local` vs `Shared` ownership labels!), `#pj-global-search` (`230px`) already truncates placeholder `"Filter scenarios, component, t"`. |
| [`03_failures_clearing_dark_1440.png`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/screenshots/03_failures_clearing_dark_1440.png) | `1440×900` | Dark | `clearing` Failures (`All (18)`) | Obsidian-slate contrast verified: `.pj-case-display` `15.27:1`, `.pj-pill.passing` `6.82:1`, active tab `15.75:1`. |
| [`04_failures_stress_longnames_light_1440.png`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/screenshots/04_failures_stress_longnames_light_1440.png) | `1440×900` | Light | `qi-ui-stress-validation` `#4281` Failures (`560` failed / `2,000` total) | Verifies `SCALE-02` wrapping on ~200-char mixed CJK/English scenario names (`overflow-wrap: anywhere`), `PB`/`TI`/`AB`/`SI` defect chips, `Showing 1–50 of 560`, `0px` table overflow. |
| [`05_compare_clearing_light_1440.png`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/screenshots/05_compare_clearing_light_1440.png) | `1440×900` | Light | `clearing` Compare (`#4221 → #4222`) | Baseline `[B]` / Candidate `[A]` pickers, 3×3 transition matrix, independent eligibility vs confidence panes, consistent Context Ribbon across tabs. |
| [`06_evidence_inspector_light_1440.png`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/screenshots/06_evidence_inspector_light_1440.png) | `1440×900` | Light | `clearing` Evidence Inspector (`Launch #4235`, `PASSED` item) | Right-anchored `<dialog class="pj-drawer">` (`530×900px`, backdrop `rgb(15 23 34 / 0.42)`). Confirms `PASSED` items already render cleanly with neutral green `• PASSED` pill and dark `#14202d` log box! |
| [`07_failures_clearing_light_1024.png`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-discovery/design/screenshots/07_failures_clearing_light_1024.png) | `1024×900` | Light | `clearing` Failures (`1024px` breakpoint) | `.pj-project-tag` auto-hidden (`<=1260px`). `#pj-global-search` shrinks to **`164px`** (`"Filter scenarios, c"`), leaving **`126px`** slack between `Group by` and search (`~70px` at `968px` iframe min). |

> **Native ReportPortal UI Note:** Navigating to `http://rp-2607.localhost:18080/ui/#clearing/launches/all` using only the seeded `portfolio` `localStorage.token` returned an unrendered container in headless Chrome (`innerText.length === 0`, `service-ui:5.15.6` auth bootstrap). Native RP interaction comparison in Phase 1 relies on `service-api:5.15.6` routes (`rpLinks.ts`) and will be verified alongside Agent B's API findings.

---

## 3. Section-by-Section Implementation Audit (Section 6 Checklist)

### 3.1 Project Header & Global Toolbar (`.pj-topbar`)
- **Source:** [`ProjectChrome.tsx:273-404`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/components/ProjectChrome.tsx#L273-L404), [`project.css:31-202`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/project.css#L31-L202)
- **Measured live geometry (`1440px`):** `1440 × 47px`, sticky `top: 0`, `z-index: 30`, `backdrop-filter: saturate(140%) blur(8px)`, `background: var(--topbar-bg)`.
- **Measured live geometry (`1024px`):** `1024 × 45px`, wraps cleanly below `1120px` if needed.
- **Zones:**
  - Left (`.pj-brand-crumb`): `23×23px` SVG mark, `Portfolio` breadcrumb link (`#/`), `/` sep, project `<select class="pj-project-select">` (`clearing`, `nick_personal`, `qi-fte-poc`, `qi-ui-stress-validation`, `risk`, `trading`), hairline-separated tag `Quality Intelligence` (hidden `<=1260px`).
  - Center-left (`.pj-mode-nav`, `w: 413px`, `h: 46px`): Exactly **4 workspace tabs** (`Overview`, `Failures [N]`, `Compare [N]`, `Stability & Timing [N]`). Active tab marked via `aria-current="page"` with `2px solid var(--slate)` bottom bar. *(Non-negotiable: NO fifth tab.)*
  - Right (`.pj-topbar-right`, `w: 282px`, `h: 30px`): `ReportPortal ↗` external link, conditional `Open full view ↗` (when `isEmbeddedInRp()`), Refresh `.icon-btn`, Language `.lang` select (`English` / `简体中文` / `繁體中文`), Theme toggle `.icon-btn` (`sun`/`moon`).

### 3.2 Persistent Context Ribbon (`.pj-context-bar`)
- **Source:** [`ProjectChrome.tsx:406-674`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/components/ProjectChrome.tsx#L406-L674), [`project.css:205-307`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/project.css#L205-L307)
- **Measured live geometry (`1440px`):** `1440 × 51px` (`y: 47`), inner `.pj-context-row` `1400 × 36px`, sticky `top: 47px`, `z-index: 25`, `background: var(--sunken)`. At `<=1120px`, becomes `position: static` and `flex-wrap: wrap`.
- **Controls (left to right):**
  1. **Scope selector** (`.pj-ctx-select.preset`, `h: 27px`, `max-width: 245px`): Accented `--accent` text (`font-weight: 610`), `--wash-border`. Lists governed streams (`stream:*`) and observed scopes (`obs:all`, `name:*`, `attr:*`) with qualified launch counts (and `qualified / totalAvailable` when `overview.scanIncomplete`). Changing scope wipes `anchorLaunchId`, `brushRange`, `analysis`, `historyMatrix`, `stabilityDto` (`ProjectApp.tsx:996-1007`).
  2. Vertical hairline divider (`.pj-ctx-divider`, `1×18px`, hidden `<=1120px`).
  3. **Time-window selector** (`.pj-ctx-select`): Fixed 8 options (`7d`, `14d` default, `30d`, `5r`, `10r`, `20r`, `30r`, `all`). Slices qualified cohort, diagnostic events, and reporting gaps strictly (`sliceCohortByWindow`, `DI-02`).
  4. **Group by selector** (`.pj-ctx-select`): Dynamically discovered item attribute dimensions (`component`, `layer`, `priority`, etc.) with `(coveragePct%)`, fallback `__SUITE__`.
  5. **Right tools cluster** (`.pj-ctx-tools`, `margin-left: auto`, `gap: 6px`):
     - Existing contextual search (`#pj-global-search`, audited in detail in §3.3).
     - `View` settings button (`.pj-btn-tool`, `63×26px`) opening a `316px` non-backdrop popover (`.pj-popover-panel`).
- **Live Horizontal Pixel Budget (`clearing`, `en`):**

| Viewport | `.pj-context-row` | `Scope` | `Window` | `Group by` | Left Total (+gaps) | `#pj-global-search` | `View` btn | **Remaining Free Slack** |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **`1440×900`** | `1400 px` | `~267 px` | `~156 px` | `~194 px` | `~650 px` | **`230 px`** | `63 px` | **`~451 px`** |
| **`1024×900`** | `1000 px` | `267 px` | `156 px` | `194 px` | `641 px` | **`164 px`** | `63 px` | **`126 px`** |
| **`968px` (RP iframe min, est.)** | `948 px` | `267 px` | `156 px` | `194 px` | `641 px` | `155 px` | `63 px` | **`~83 px`** *(even less in `zh-CN`/`zh-TW`)* |

- **Conditional Row 2 — Explicit Filter Ownership Chips (`.pj-active-chips`, `DI-06`):** Renders `Applied here:` chips for `shared.attrs`, `shared.q` (`Search: "…"`), historical `Anchor: #id` (amber `.pj-chip.amber`), brushed timeline range, and dashed `.pj-chip.inactive` pills for inactive cross-workspace filters (`Saved in Failures: …`, clickable to jump back!). **Ideal home** for a dismissible **`Return to search results (p. N)`** session chip (`UX-06`)!

### 3.3 Existing Search Component (`#pj-global-search`) — Task Amendment Audit
- **Source:** [`ProjectChrome.tsx:466-478`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/components/ProjectChrome.tsx#L466-L478), [`ProjectApp.tsx:415-425, 1017`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/ProjectApp.tsx#L415-L425), [`state.ts:137-217, 396`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/state.ts#L190-L217).
- **Markup:** `<label class="pj-ctx-search">` → `<Icon name="search" size={12} />` → `<input id="pj-global-search" type="search" value={shared.q} />` → `{!shared.q && <kbd>/</kbd>}`.
- **CSS Dimensions:** `height: 26px`, `width: clamp(148px, 16vw, 235px)` (`230px` at `1440px`, `164px` at `1024px`), `border-radius: 5px`, `padding: 0 7px`, `gap: 6px`. Focus ring uses `:focus-within` with `border-color: var(--slate); box-shadow: var(--focus);`.
- **Keyboard Activation:** Global `window` `keydown` listener intercepts `/` when `!inspectorTarget` and active element is not `input|textarea|select`, focusing `searchInputRef.current`.
- **Matching Semantics (`matchesSharedFilters`):**
  - **100% synchronous client-side filtering** (zero HTTP calls on keystroke).
  - Case-insensitive substring (`hay.includes(q)`) over `displayName`, `name`, `testCaseId`, `suitePath`, `attributes` (`k:v` and `v`), and `errorExcerpt`.
  - **Propagates to ALL 4 Workspaces simultaneously:**
    - `OverviewWorkspace.tsx:310` — filters `analysis.items` (What Changed feed & breakdowns for the single Anchor Launch).
    - `FailuresWorkspace.tsx:182` — filters `basePool` (single Anchor Launch) + dynamically recomputes facet counts and coordinated bar/defect charts + resets table page to `1`.
    - `CompareWorkspace.tsx:170` — filters `compareDto.rows` (selected pair only) + recomputes 3×3 transition matrix and exception counts + resets page to `1`.
    - `StabilityWorkspace.tsx:212` — filters `stabilityDto.cases` (active Scope cohort) + recomputes KPI summary cards and tables (`FR-02`) + resets page to `1`.
  - **URL Sync:** Syncs live to hash query parameter `?q=<trimmed>` via `window.history.replaceState` (`ProjectApp.tsx:628`).
- **Subtle UX Copy Finding:** In `en.json`, the placeholder already says `"Filter scenarios, component, testCaseId… (/)"` (note redundant `"(/)` next to the rendered `<kbd>/</kbd>` badge — truncating the placeholder early!), while `aria-label` says `"Search scenarios, attributes, or testCaseId"` and chip prefix says `"Search"`. Aligning local filtering vocabulary cleanly around *Filter* (current view) vs *Find / Search across launches* (project-wide) removes latent mental-model ambiguity.

### 3.4 Existing Modal, Drawer, and Popover Patterns
The repository uses **three clean, distinct overlay patterns** — zero third-party modal/UI libraries:
1. **Slide-over Modal `<dialog>` (`EvidenceInspector.tsx:138`, `.pj-drawer`):** Native HTML `<dialog>` via `.showModal()`, right-anchored `width: min(530px, 100vw)`, `height: 100vh`, `::backdrop { background: rgb(15 23 34 / 0.42); }`. Intercepts native `cancel` event (`Escape`), supports backdrop click (`e.target === dialogRef.current`), tracks `prevFocusRef`, focuses `titleRef` (`tabIndex={-1}`), restores focus on close.
2. **Non-Blocking Toolbar Popover (`ProjectChrome.tsx:130-152, 504`, `.pj-popover-panel`):** `position: absolute`, `z-index: 50`, `width: 316px`, `border-radius: 9px`, `box-shadow: var(--shadow-pop)`. Explicitly implements **FR-06**: NO backdrop and NO `preventDefault()`/`stopPropagation()` on outside clicks so users' intended clicks elsewhere are **never swallowed**! Closes on `Escape` and restores focus to trigger button.
3. **Responsive Side Panel (`ProjectPanel.tsx` in Portfolio Overview):** Non-modal push panel `>=1400px` (`--cx-w: clamp(420px, 32vw, 475px)`), overlay `1100–1399px`, modal sheet `<1100px`.
4. **FilterMenu Dropdown (`primitives.tsx:276-354`, `.fmenu__pop`):** Checkbox popover (`z-index: 45`, `max-height: 280px`) with keyboard `Escape` support.
5. **Toast Region (`base.css:878-896`, `.toast-region` / `.toast`):** Bottom-centered fixed floating confirmation banner (`z-index: 60`, `--btn-primary-bg` / `--btn-primary-fg`).

> **Note:** There is **no existing centered wide modal** CSS class in `project.css` yet — creating a `<dialog class="pj-modal">` directly extends the proven native `<dialog>.showModal()` accessibility pattern of `.pj-drawer` while keeping the right edge completely free for `EvidenceInspector`.

### 3.5 Failures Workspace & Long Scenario-Name Handling
- **Source:** [`FailuresWorkspace.tsx`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/components/FailuresWorkspace.tsx), [`project.css:1481-1899`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/project.css#L1481-L1899).
- **Layout:** `grid-template-columns: 214px minmax(0, 1fr)` (`180px` at `<=1260px`, stacked `1fr` at `<=780px`).
- **Facet Rail:** Explicitly distinguishes `Local` vs `Shared` ownership right inside `.pj-facet-title` headers (`--ink-3`, `9.5px`). Dynamic attributes hidden when empty.
- **Density-Aware Scenario Cell (`SCALE-02`):**
  - `.pj-case-display`: `font-weight: 610`, `line-height: 1.3`, **`overflow-wrap: anywhere; word-break: normal;`** — verified on live `qi-ui-stress-validation` `#4281` handling ~200-char CJK + English titles with `0px` horizontal overflow!
  - `hasDistinctRawName()` (`state.ts:169`) prevents duplicate twin-line scenario titles.
  - Compact mode renders `.pj-case-sub-compact` (single truncated inline row: `testCaseId · errorExcerpt`). Measured row height: **`42.5 px`** (single-line) to **`104.9 px`** (5-line wrapped stress title).
  - Comfortable mode stacks `.pj-case-title` + `.pj-case-err` with `--row-py: 10px`, `--cell-px: 12px`, `--font-table: 13px`. Measured row height: **`54.8 px`** (single-line).
- **Pagination (`TablePagination.tsx`):** Reused across Failures, Overview Component Breakdown, Compare, and Stability. Supports `25 | 50 | 100` rows per page, `Showing {start}–{end} of {total}`, `Previous` / `Page X of Y` / `Next`. *(Currently assumes exact `totalItems` known — cross-launch search needs an honest unknown-total mode when `total === null`.)*

### 3.6 Evidence Inspector (`EvidenceInspector.tsx`)
- **Measured size:** `530 × 900 px` at `1440×900`.
- **On-demand loading:** Fetches `GET /items/:id/evidence` **only** on click (never preloaded for tables!).
- **Already supports:** `PASSED`, `FAILED`, `SKIPPED`, `INTERRUPTED` status pills honestly (verified in `06_evidence_inspector_light_1440.png`!); native `testCaseId` / `codeRef` / `testCaseHash` metadata pills; item-level attributes; duplicate `testCaseId` sibling breakdown (`DI-04`); retry attempt breakdown (`PD-DI-26/27`); cohort history grid tiles; dark `#14202d` copyable syntax-tinted log excerpt; direct `Open Item in ReportPortal ↗` & `Open Launch #id in RP ↗` buttons (`rpLinks.ts`).
- **Integration Hook Needed for `UX-06`:** Optional `returnToSearch?: { label: string; onReturn: () => void }` action inside `.pj-drawer-head` when opened via *Find Test Executions*.

### 3.7 Tokens: Typography, Spacing, Status Colors & Icons
- **Typography:**
  - `--font`: `'Geist Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif` (`PingFang SC` for `zh-CN`, `PingFang HK` for `zh-HK`).
  - `--mono`: `'Geist Mono Variable', ui-monospace, 'SF Mono', Menlo, Consolas, monospace`.
  - Root font size in `.pj-root`: `13px` (`--font-table: 12px` compact / `13px` comfortable; `11px` thead & pills; `10.5px` eyebrow & mono chips).
- **Density Variables (`.pj-root[data-density]`):**
  - `compact` (default): `--row-py: 5px; --cell-px: 9px; --font-table: 12px;`
  - `comfortable`: `--row-py: 10px; --cell-px: 12px; --font-table: 13px;`
- **Radii & Motion:** `--radius: 10px`, `--radius-sm: 8px`, `--radius-xs: 6px`; `--ease-ui: cubic-bezier(0.2, 0, 0, 1)`, `--dur-fast: 140ms`, `--dur-panel: 180ms`. Full `prefers-reduced-motion: reduce` override in `base.css:928`.
- **Semantic Status Palette (WCAG AA `>= 4.5:1` Verified Live):**

| Semantic Role | Light Foreground | Light Wash / Border | Dark Foreground | Dark Wash / Border |
|---|---|---|---|---|
| **Passed / Healthy** | `#24654b` (`--green`) | `rgb(36 101 75 / 0.10)` / `0.28` | `#6bc496` | `rgb(107 196 150 / 0.12)` / `0.34` |
| **Failed / Critical** | `#963c35` (`--critical`) | `rgb(150 60 53 / 0.095)` / `0.28` | `#f3958c` | `rgb(239 124 114 / 0.13)` / `0.34` |
| **Skipped / Attention / Partial** | `#785214` (`--attention`) | `rgb(168 113 24 / 0.11)` / `0.30` | `#e7b865` | `rgb(231 184 101 / 0.13)` / `0.34` |
| **Ambiguous / Reintroduced** | `#5b4578` (`--plum`) | `rgb(91 69 120 / 0.10)` / `0.28` | `#c7a9ec` | `rgb(199 169 236 / 0.13)` / `0.34` |
| **Info / Accent / Slate** | `#2d4d70` (`--accent`) | `rgb(47 84 120 / 0.075)` / `0.18` | `#8cb7e4` | `rgb(124 168 216 / 0.12)` / `0.24` |
| **System Issue / Stale** | `#4a627d` (`--stale`) | `rgb(74 98 125 / 0.10)` / `0.28` | `#9db6d3` | `rgb(157 182 211 / 0.13)` / `0.32` |
| **Primary CTA** | `#ffffff` (`--btn-primary-fg`) | `#172638` (`hover: #25405f`) | `#f3f7fc` | `#2e5684` (`hover: #38689e`) |

- **SVG Icon Set (`primitives.tsx:11-59`, `16×16` stroke `1.5`):** `external`, `refresh`, `sun`, `moon`, `search`, `chevron`, `close`, `back`, `filter`, `check`, `info`, `globe`, `clock`, `scope` — **almost every icon needed for Find Test Executions already exists!**

### 3.8 Localization Terminology & Register (`intl.ts` + `locales/*.json`)
- Stack: `react-intl` / FormatJS (`en` → `en-GB`, `zh-CN` → `zh-CN`, `zh-TW` → **`zh-HK` Hong Kong FinTech register**!).
- Total keys in baseline: `1,257` per locale.
- Verified key terminology distinctions:
  - `en`: `Filter` (local), `Search` (discovery), `Launch`, `Scenario`, `Scope`, `Skipped`, `View`, `Open in RP`, `Local` / `Shared`.
  - `zh-CN`: `筛选`, `搜索`, `运行`, `测试场景`, `范围`, `跳过`, `视图设置`, `在 RP 中打开`, `局部` / `共享`, `质量洞察`.
  - `zh-TW` (**Hong Kong register**): `篩選`, `搜尋`, `運行`, `測試場景`, `範圍`, `略過` *(not 跳過)*, `檢視設定` *(not 檢視/視圖)*, `在 RP 開啟`, `現時` *(not 目前)*, `項目` *(not 專案)*, `質素洞察` *(not 品質)*, `紀錄` *(not 記錄)*, `日誌`.

---

## 4. Reusable Components & CSS Classes Inventory

| Category | Exact File / Symbol / CSS Class | Reuse Strategy for *Find Test Executions* |
|---|---|---|
| **Icons & Links** | `Icon` (`search`, `filter`, `close`, `back`, `chevron`, `check`, `clock`, `scope`, `info`, `external`, `refresh`), `ExternalLink` (`primitives.tsx`) | Reuse directly — zero new icon library required. |
| **Deep Links** | `testItemUrl()`, `launchUrl()`, `projectLaunchesUrl()` (`data/rpLinks.ts`) | Reuse directly for native RP fallback (`UX-09`) and secondary links. |
| **Buttons & Focus** | `.btn`, `.btn--sm`, `.btn--primary`, `.btn--ghost`, `.text-button`, `.icon-btn`, `.pj-btn-tool`, `.pj-rp-mini`, `:focus-visible` (`--focus`) | Reuse directly for `Search`, `Cancel`, `Filters`, `Inspect execution`, `Close`, `Open in RP ↗`. |
| **Pills & Tags** | `.pj-pill` (`.passed`, `.failed`, `.skipped`, `.interrupted`, `.missing_identity`, `.neutral`), `.pj-def-tag` (`TO_INVESTIGATE`, `PRODUCT_BUG`, `AUTOMATION_BUG`, `SYSTEM_ISSUE`, `NO_DEFECT`, `UNCLASSIFIED`), `.pj-attr-chip`, `.pj-scope-tag`, `.pj-mark.excluded` | Reuse directly — guarantees 100% status/defect visual parity with Failures & Inspector. |
| **Filter Chips** | `.pj-active-chips`, `.pj-chip`, `.pj-chip.amber`, `.pj-chip.inactive`, `.pj-chip.clear-btn` | Reuse inside modal active-filter summary AND for the `Return to search results` chip in Context Ribbon. |
| **Banners & Notices** | `.pj-notice` (default amber, `.info`, `.danger`), `.pj-tl-empty-window`, `.pj-degraded-banner` | Reuse for truncated scope (`S11`), unknown total (`S12`), cancelled (`S07`), timeout (`S08`), API error (`S09`), empty results (`S04`). |
| **Progress & Skeletons** | `.pj-progress-bar-box`, `.pj-progress-track`, `.pj-progress-fill.indeterminate`, `.pj-skel`, `.pj-skel-row` | Reuse for `S02` in-progress & `S06` slow query with `Cancel` button (mirrors L3 History/Stability UX). |
| **Tables & Wrapping** | `.pj-table-scroll`, `.pj-data-table`, `.pj-case-display`, `.pj-case-title`, `.pj-case-sub-compact`, `.pj-root[data-density]` | Reuse density variables and `SCALE-02` `overflow-wrap: anywhere` rules inside modal table. |
| **Pagination** | `TablePagination.tsx` (`.pj-pagination`, `.pj-pg-range`, `.pj-pg-controls`, `.pj-pg-nav`) | Extend with optional `totalItems: number | null` + `hasMore?: boolean` prop for honest unknown-total mode (`S12`). |
| **Formatters** | `fmtCount`, `fmtDurationMs`, `fmtShortDateTime`, `hasDistinctRawName` (`project/state.ts`), `formatLeafStatus` (`project/i18nFormat.ts`) | Reuse directly — preserves `en-GB` / `zh-CN` / `zh-HK` formatting consistency. |
| **Popover Dismissal** | Non-swallowing click-outside pattern (`ProjectChrome.tsx:130-152`, `FR-06`) | Reuse directly for the `#pj-global-search` focus handoff popover! |
| **Modal `<dialog>`** | Native `<dialog>.showModal()` + `cancel` event + `prevFocusRef` restoration (`EvidenceInspector.tsx:99-135`) | Extract/reuse exact lifecycle pattern for `<dialog class="pj-modal fte-modal">`. |
| **Toast Confirmation** | `.toast-region` / `.toast` (`base.css:878-896`) | Reuse for calm non-blocking navigation confirmation (`S15`). |
| **Auth Error Handling** | `PortfolioAuthError` / `shouldClearSnapshotOnError` (`ProjectApp.tsx:216-239`) | Reuse for `S10` `401`/`403` state wipe isolation. |
