# Find Test Executions — V3.2 Design Specification

- **Stage:** Checkpoint 1 / Stop Point 1 (Design Integration — **zero production code changes**)
- **Date:** 2026-12-06
- **Decision Basis:** Manual human review of V3.1 Options A, B, and C (`2026-12-06 09:27 +08:00`)
- **Primary Prototype:** [`option-hybrid-final.html`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/option-hybrid-final.html)
- **Comparison Hub:** [`index.html`](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/prototype/index.html)
- **Preserved V3.1 Baselines (untouched):** `option-a-workspace-sheet.html`, `option-b-split-drawer.html`, `option-c-command-focus.html`
- **Verification Status:** Designer Node syntax, i18n parity (`317/317/317`), and 35-permutation headless render smoke checks pass; **independent Chrome UX verification and independent QA contract re-audit are pending.**

---

## 1. Concept & Product Naming

**V3.2 — Unified Sheet & Adaptive Investigation** (*feature title remains calm and plain-language: **Find test executions***).

Following Checkpoint 1 human review:
- **Option A** was retired as primary direction because its persistent left filter rail splits visual attention for a lightweight execution discovery utility.
- **Option C** was selected for **search & filtering** (cohesive top query bar paired with compact scoped facet popovers).
- **Option B** was selected for **execution detail & investigation** (continuous side-by-side stepping across multiple executions while keeping surrounding results in view).

Rather than pasting Option B's DOM underneath Option C's header, V3.2 unifies them into **one calm floating sheet** (`min(97.5vw, 1800px) × calc(100vh - var(--harness-h) - 14px)`) with a **strictly fixed-height 110 px 3-band command header** (`36 + 40 + 34 px`), a generic client-side **differentiating tag ranker**, and a **container-measured 4-state canvas**: `browse`, `split`, `expand`, and `overlay`.

---

## 2. Retained, Discarded & Newly Improved vs. V3.1 B & C

| Area | Retained from Option C | Retained from Option B | Discarded | Newly Improved in V3.2 |
| --- | --- | --- | --- | --- |
| **Surface & framing** | Floating elevated sheet with calm dimmed/blurred Dashboard rim signalling temporary utility (not a 5th workspace) | Generous wide-screen canvas ratio (`~97.5vw` up to `1800px`) | V3.1 C's tighter `96vw / 1720px` cap; V3.1 B's heavy double-card border gutter | Tightens inset to `4px` below `1060px` so `1024×576` (`1280@125%`) keeps full utility; single `1px` vertical hairline in Split mode |
| **Search & filters** | Joined `[Scenario name \| Test Case ID]` bar + 4 scoped pill popovers (`Status`, `Window`, cobalt `L` Launch, plum `C` Case) | Explicit `Search` / `Discard` draft model (zero search-while-typing) | V3.1 B's floating `344px` left filter drawer + scrim; V3.1 C's unconstrained multi-line chip wrap | Inline clear-query `×` button (`fte-clear-query-btn`); amber corner diff dot on each facet pill; **bounded single-row chip tray** with DOM-measured `+N more ▾` grouped popover (`HYB-04`); automatic sheet-edge popover clamping |
| **Dashboard preservation cue** | Compact green pill inside top bar (no extra full-width banner row) | Locked read-only Dashboard invariants | Separate `26px` horizontal strip eating vertical row height | Pill is clickable (`fte-context-strip`), opening read-only `Preserved Dashboard context` snapshot popover (`Project / Workspace / Scope / Anchor / Baseline / Local filter`) |
| **Results table** | Clean 6-column balanced layout, direct scenario click-through (no repeated *Inspect* buttons) | High vertical density (`--row-py: 4.5px`) | Raw unsorted first-tag printing (`cycle_id` / `component` repeated on every row); 3-line wrapped `Executed` cell (`DEF-UX-014a`); stretched sort `<select>` (`DEF-UX-013`) | **Variance-ranked `Differentiating tags` column** (`HYB-03`); `114px` `Executed` column strictly 2 lines (`white-space: nowrap` date+time / duration); sort `<select>` capped at `138px` (`116px` in split) |
| **Detail investigation** | Full-sheet 2-column deep reading layout (`Expand`) | Continuous side-by-side Split View + compact left list + `↑ Prev / ↓ Next` stepper | Hardcoded `window.innerWidth >= 1380`; simulated full-launch duplicate sibling list | **`ResizeObserver` on `.hyb-canvas`** (`SPLIT_MIN_WIDTH = 1180px`, `HYB-02`); clean 2-way segmented toggle (`[Split \| Expand]` or `[Overlay \| Expand]`); hides Bands 2 & 3 softly during `Expand` while displaying `Unapplied draft kept` badge when dirty; dark log box with **`Wrap lines / No wrap`** toggle (`HYB-06`); **strict current-page siblings** + honest `search_preview` note (`HYB-07`) |

---

## 3. Resolution of Integration Risks (`HYB-01`..`HYB-07`)

### `HYB-01` — Experience Coherence
- Shared v0.5.7 Precision Editorial Slate tokens (`shared-tokens.css`), unified cobalt (`L`, `--ltag-*`) vs. plum (`C`, `--itag-*`) tag scope semantics across pills, popovers, bounded chip tray, table cells, split-list micro-tags, and Inspector sections.
- Zero duplicated headers or competing card frames: transitioning from `browse` → `split` divides the exact same canvas with a `1px solid var(--line-2)` hairline and softly tints the left list (`--surface-2`) behind the crisp `--surface` Inspector.
- One-shot entrance animations (`.is-entering`, cleared immediately after DOM commit — `DEF-UX-006`).

### `HYB-02` — Container-Aware Adaptability (`ResizeObserver`)
Instead of checking `window.innerWidth >= 1380`, V3.2 observes the actual rendered `.hyb-canvas` container width (`data-canvas-width` + `data-layout-mode` attributes exposed on both `[data-testid="fte-dialog"]` and `[data-testid="fte-canvas"]`).

- **`SPLIT_MIN_WIDTH = 1180 px`** (left compact list: `clamp(404px, 34%, 540px)`, right Inspector: `1fr`).
- **`EXPAND_TWOCOL_MIN = 1020 px`** (2-column grid `minmax(0, 1.52fr) minmax(0, 1fr)` inside `Expand`, collapsing to 1 column below `1020px`).

| Viewport (CSS px) | Effective Scenario | Measured Canvas Width | Auto Detail Mode | Left List / Right Inspector |
| --- | --- | --- | --- | --- |
| `1920 × 1080` | 100% desktop | `1798 px` | **`split`** | `540 px` / `1257 px` |
| `1728 × 1117` | 100% 16" laptop | `1683 px` | **`split`** | `540 px` / `1142 px` |
| `1536 × 864` | `1920 × 1080 @ 125%` | `1496 px` | **`split`** | `509 px` / `986 px` |
| `1440 × 900` | 100% standard laptop | `1402 px` | **`split`** | `477 px` / `924 px` |
| `1280 × 720` | 100% HD laptop | `1246 px` | **`split`** | `424 px` / `821 px` |
| `1152 × 720` | `1440 × 900 @ 125%` | `1121 px` | **`overlay`** | `min(780 px, 93%)` slide-over |
| `1024 × 576` | `1280 × 720 @ 125%` | `1014 px` | **`overlay`** | `min(780 px, 93%)` slide-over |

Resizing across `1180 px` re-renders only when the boolean capability flips, preserving selected `(launchId, itemId)`, uncommitted draft, page number, and full-table `savedScrollTop`.

### `HYB-03` — Generic Result Distinguishability (`rankDifferentiatingTags`)
Implemented as a pure, domain-neutral helper `FTE_V3.rankDifferentiatingTags(rows, appliedQuery)` over already-fetched page rows (zero extra API calls, zero clearing-specific keywords):

- **Tier 0 (highest):** Differs among same-`name` or same-`testCaseId` sibling rows on the current page (highlighted with solid scope border).
- **Tier 1:** Matches an active **multi-value `OR` launch filter key** (e.g. `env:sit` when filtering `env:sit OR env:uat`), showing which branch matched.
- **Tier 2:** Varies across the visible page (`1 <= freq < N`), ranked by discrimination balance (`|freq / N - 0.35|`, rarer tie-breaker).
- **Tier 3:** Constant non-filter tags (fallback so single-row pages stay informative).
- **Tier 4 (folded):** Exact single-value active filter tags (e.g. `cycle_id:20261205-001`, `component:Margin Calculation`) folded out of primary cells into the `+NL` / `+NC` tooltip (`"{n} active filter tag(s) also matched"`). If *all* tags on a row are folded, a subtle dashed tag chip prevents an empty cell.

Verified output examples (deterministic mock):
- `clearing` flagship row 1 (`#4301/#91001`): folds `cycle_id:20261205-001` & `component:Margin Calculation`; surfaces `eod-critical`, `build:rel:2026.12.05-rc1`, `run_type:system` (`L`) and `priority:p0`, `spec:iso20022:pacs008`, `layer:api` (`C`).
- `clearing` heavy preset (`env:sit OR env:uat` + 8 other tags): promotes `env:sit` to `#1`.
- `payments-api` row 1 (`#2122/#50001`): surfaces `region:eu-west`, `nightly`, `service:checkout` (`L`) and `endpoint:v2/charges`, `smoke`, `protocol:grpc` (`C`).
- In **Split View**, every left-rail item renders `name`, `status` + `defect`, `launchName #id` + exclusion badge + timestamp/duration, `paramsLabel` (e.g. `slice=1` / `client=web`), `testCaseId`, retry count `×N`, and top differentiating `L` + `C` tags so duplicate rows across both independent and shared system launches stay immediately distinguishable.

### `HYB-04` — Single-Row Bounded Chip Tray & Overflow Popover
- Band 3 is strictly `height: 34px; flex-wrap: nowrap; overflow: hidden`. Header height stays **constant at `110 px`** even under the `heavy` preset (`10` tags = `13` total filter chips incl. OR key, colon values, bare tags).
- Post-render and inside `ResizeObserver`, `layoutChipTray()` measures each rendered `.tag-chip` width against `.hyb-chips-zone`. Overflowing chips receive `.is-overflow-hidden` and collapse into **`+N more ▾`** (`fte-chips-overflow-btn`), which switches to dashed amber styling whenever any hidden chip is a pending draft add/remove.
- Clicking `+N more ▾` opens **`Active & draft filters ({n})`** (`fte-chips-overflow-popover`), grouped into *Status & window*, *Launch criteria & tags*, and *Case criteria & tags*, with live `×` / `↺` controls, *Discard draft*, and *Apply & search*.

### `HYB-05` — Presentation-Agnostic Shared Engine
Decoupled `FTE_V3.createController(config)` in `shared-engine.js` with optional hooks (`autoCloseFiltersOnSearch`, `isSplitActive`, `afterRender`, `onClick`, `onEscape`, `onKeyDown`, plus `api.stepDetail`) while keeping 100% backward-compatible defaults for untouched V3.1 Options A, B, and C. Preserves:
- Zero Dashboard mutation (`Workspace`, `Scope`, `Anchor Launch`, `Baseline`, `localQ`).
- Immediate abort + state wipe on project switch or `403` access revocation.
- Exact `savedScrollTop` restoration when returning from `split`, `expand`, or `overlay` (returning from `expand` resets `detailMode` to `'split'` so the next row opens cleanly in continuous Split View; `J`/`K` stepping inside `expand` remains in `expand`).
- Modal `Tab` / `Shift+Tab` focus trap + `inert` on `.pj-root` (`DEF-UX-003`).

### `HYB-06` — Long Logs, Stack Traces & Typography
- Added realistic multi-line traces in `shared-data.js` (`22` lines on `clearing` `#4301/#91001` and Page 3 `#4314/#91102`; `10` lines on `payments-api` `#2122/#50001`).
- Logs sit immediately beneath the compact status/duration card in Split View (`max-height: 300px`) and expand into the primary left reading column (`minmax(0, 1.52fr)`, `min-height: 290px`, up to `calc(100vh - var(--harness-h) - 255px)`) in `Expand` mode.
- Dark slate log header (`#1b2a3a` with `#dce6f0` title and `#c2d2e3` line count pill for WCAG AA contrast) offers **`Wrap lines` / `No wrap`** (`fte-log-wrap-toggle`) and **`Copy logs`**. When `No wrap` is active, horizontal scroll stays strictly inside `.hyb-log-body` (`0 px` document overflow).
- `SCALE-02` token wrapping (`min-width: 0; overflow-wrap: anywhere; word-break: normal`) across scenario names, launch names, `testCaseId`, suite paths, `codeRef`, and tag chips.

### `HYB-07` — Honest `search_preview` & Contract Audit Remediations
- **`DIV-09` (`mode=search_preview`):** Evidence Inspector computes same-launch same-`testCaseId` siblings **strictly from `state.result.rows` (current page only)** — never scanning outside the page:
  - When `pageSiblings.length > 1`: renders `fte-page-siblings` with clickable `View` jump buttons (clicking an unavailable sibling routes through inline `fte-inspector-step-error` so feedback stays visible even in `Expand` mode, with zero silent substitution) + explicit disclosure: *"On this page only · Full-launch duplicate check is omitted in fast search preview."*
  - When `pageSiblings.length <= 1`: renders compact `fte-preview-notice` explaining full-launch duplicate check & baseline history are omitted in fast search preview, pointing to `Open launch #{id} in RP ↗`.
- **`AUD-34` (`BACKEND_CONTRACT_V3 §8.3`):** Separated pure `200/540` candidate cap (`simState=partial_cap` → emits `upper_bound` with `iattr` post-filter or `exact_within_bounds` without, plus companion `Partial coverage · 200/540 launches` badge) from strict partial launch failure (`simState=partial_launch_fail` → emits `totalKind: 'partial_coverage'`, `total: null`, `totalElements: null`, `upperBoundTotalElements: null`, `cov.partialIncomplete` badge).
- **`AUD-35`:** Pre-2000 and future custom date validation now emits `apiCode: 'invalid_time_range'`.
- **Inspector matched-tag highlight:** Case and Launch tags inside the Inspector that match `state.applied` display a crisp border ring and `✓` mark.
- **V3.1 cosmetic fixes:** `DEF-UX-013` (capped sort `<select>`), `DEF-UX-014a` (2-line `Executed` column), `DEF-UX-014b` (aligned Hub reference card CTA baselines), `DEF-UX-014c` (Hub comparison table quotes verified Chrome 158 V3.1 row counts).

---

## 4. Keyboard Map

*(All single-letter shortcuts are disabled while focus is inside `<input>`, `<textarea>`, or `<select>`.)*

| Shortcut | Scope | Action |
| --- | --- | --- |
| `Alt+Shift+F` | Anywhere | Open cross-launch search overlay |
| `/` | Dashboard (overlay closed) | Focus local `#pj-global-search` |
| `Shift+Enter` | `#pj-global-search` | Open cross-launch search seeded with local query |
| `/` | Overlay open (`browse`/`split`/`overlay`) | Focus `fte-query-input` |
| `Enter` | Tag input (`fte-lattr-input` / `fte-iattr-input`) | Add tag draft (or submit search when input is empty) |
| `Enter` | Query / Launch name input | Submit search explicitly |
| `J` / `Alt+↓` | Inspector open | Step to next execution on current page |
| `K` / `Alt+↑` | Inspector open | Step to previous execution on current page |
| `E` | Inspector open | Toggle `Split ↔ Expand` (or `Overlay ↔ Expand` when narrow) |
| `Alt+←` | Inspector open | Return directly to full-width results (exact scroll + focus) |
| `Esc` | Layered | 1. Tag suggestions → 2. Active popover → 3. `Expand` → `Split`/`Overlay` → 4. Close Inspector (first keypress in `Split`/`Overlay`!) → 5. Close search overlay |
| `Tab` / `Shift+Tab` | Overlay open | Trapped strictly within `[data-testid="fte-dialog"]` (background `.pj-root` is `inert`) |

---

## 5. Key `data-testid` Hooks

- **Dialog & adaptive canvas:** `fte-dialog` (`data-layout-mode`, `data-canvas-width`), `fte-canvas`, `fte-context-strip`, `fte-popover-context`
- **Search & utility bar:** `fte-project-select`, `fte-density-toggle`, `fte-locale-select`, `fte-theme-toggle`, `fte-reset-btn`, `fte-close-btn`, `proto-harness-restore`, `fte-mode-select`, `fte-query-input`, `fte-clear-query-btn`, `fte-search-btn`
- **Facet pills & popovers:** `fte-pill-status`, `fte-pill-window`, `fte-pill-lattr`, `fte-pill-iattr`, `fte-popover-status`, `fte-popover-window`, `fte-popover-lattr`, `fte-popover-iattr`
- **Bounded chip tray:** `fte-chips-zone`, `fte-active-chips`, `fte-chips-overflow-btn`, `fte-chips-overflow-popover`, `fte-chips-discard-btn`, `fte-dirty-indicator`, `fte-discard-draft-btn`
- **Results & pagination:** `fte-summary`, `fte-sort-select`, `fte-notice-banner`, `fte-loading-bar`, `fte-cancel-btn`, `fte-validation-error`, `fte-table-scroll`, `fte-results-table`, `fte-split-list`, `fte-row-{lid}-{iid}`, `fte-row-link-{lid}-{iid}`, `fte-row-error-{lid}-{iid}`, `fte-page-info`, `fte-page-size-select`, `fte-empty-ready`, `fte-empty-nomatch`, `fte-access-revoked`
- **Evidence Inspector:** `fte-inspector`, `fte-back-to-results`, `fte-expand-dirty-badge`, `fte-inspector-prev`, `fte-inspector-next`, `fte-mode-split`, `fte-mode-overlay`, `fte-mode-expand`, `fte-inspector-step-error`, `fte-inspector-title`, `fte-log-wrap-toggle`, `fte-log-body`, `fte-page-siblings`, `fte-preview-notice`, `fte-inspector-rp-link`

---

## 6. Deep-Link Parameters (`option-hybrid-final.html`)

Supports: `?view=dashboard`, `?project=clearing|payments-api`, `?theme=light|dark`, `?locale=en|zh-CN|zh-TW`, `?density=compact|comfortable`, `?harness=open|collapsed`, `?page=1..N`, `?preset=flagship|page3|heavy|longLog|tcid|empty|historical|long|interrupted|defaultEmpty`, `?state=normal|slow|partial_cap|partial_launch_fail|path_d_unconfigured|err_409_deleted|err_409_modified|path_d_operator|err_429|err_410|err_504|err_502|err_403_revoked`, `?popover=status|window|lattr|iattr|chips|context`, `?detail=open|expand|overlay`.

---

## 7. Trade-Offs, Known Limits & Stage 2 Handoff Notes

1. **One facet popover open at a time:** Inherited from Option C's calm popover model — users cannot type into Launch tags and Case tags simultaneously, though switching pills is a single click and pending draft dots remain visible on both pills.
2. **Sibling detection scope:** Strictly reflects the *currently loaded page* under `mode=search_preview` (by backend contract design). If duplicates of the same `testCaseId` in the same launch straddle a page boundary, the UI honestly states *"On this page only"* and directs users to `Open launch #{id} in RP ↗`.
3. **Log preview bounds (Developer note for Stage 2):** Verify maximum returned log lines/bytes in `SearchPreviewEvidenceResponseDto` so the Stage 2 Inspector can optionally append a truncation note (`"Showing last N log entries · view full log in ReportPortal"`) when upstream logs exceed the preview cap.
4. **Estimated browse density (to be verified independently in Chrome):** At `1440×900` (`harness=collapsed`), the `110 px` header + `~98 px` subbar/thead/footer leaves `~678 px` of table viewport (unchanged even with 13 filter chips or an open popover). Exact visible-row counts, occlusion %, and live contrast ratios must be measured by the Independent UX Verification Agent.
