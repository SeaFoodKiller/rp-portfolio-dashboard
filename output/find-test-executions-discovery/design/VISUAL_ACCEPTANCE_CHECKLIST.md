# Visual Acceptance Checklist — Find Test Executions

> **Author:** Agent A — Senior Product Designer / UI/UX Specialist  
> **Phase:** Phase 3 — **v2 Revised (Aligned to Handoff 2 Verified `service-api:5.15.6` Constraints)**  
> **Target Viewports:** `1440×900` (desktop primary), `1024×900` (narrow desktop), `968×800` (embedded RP iframe min width)  
> **Themes & Densities:** Light + Dark × Compact + Comfortable  
> **Locales:** `en` (`en-GB`), `zh-CN`, `zh-TW` (`zh-HK` Hong Kong FinTech register)  
> **Date:** 2026-12-05

---

## 1. Visual Design System & Token Fidelity

| ID | Criterion | Verification Method | Target |
|---|---|---|---|
| **VA-01** | Modal shell uses exact `--surface`, `--surface-2`, `--line`, `--line-2`, `--radius` (`10px`), `--shadow-pop` tokens from `tokens.css` (zero hard-coded generic gray/blue colors). | CSS inspection + computed style audit | 100% token match |
| **VA-02** | Primary CTA (`Search`) uses `--btn-primary-bg` (`#172638` light / `#2e5684` dark) and `--btn-primary-fg` (`#ffffff` / `#f3f7fc`). | Computed color + contrast check | `>= 4.5:1` |
| **VA-03** | Status pills reuse dot-led `.pj-pill` geometry (`999px` radius, `5.5px` dot + label) with color + text redundancy (`PASSED`, `FAILED`, `SKIPPED`, `INTERRUPTED`). | Visual inspection (Light & Dark) | Never color-only |
| **VA-04** | Defect classification tags reuse monospace `.pj-def-tag` (`TI`/`PB`/`AB`/`SI`/`ND`) and appear **only** on `FAILED` items (never on `PASSED` or skipped auto-TI). | Visual & DOM assertion | 0 false defect tags |
| **VA-05** | Numeric timestamps, durations, `#launchId`, `#itemId`, page numbers, and elapsed seconds use `.num` (`font-variant-numeric: tabular-nums`) and/or `.mono`. | Computed CSS `fontVariantNumeric` | `tabular-nums` |
| **VA-06** | Light & Dark theme contrast meets WCAG AA (`>= 4.5:1` normal text, `>= 3.0:1` large text / UI borders) across modal header, inputs, chips, pills, notices, table rows, and pagination. | Automated CDP luminance script (`buildMetricsExpr`) | `0` contrast failures |
| **VA-07** | Dark Mode uses smooth single-step switching (`.theme-switching`), obsidian-slate ladder (`#0b1017` → `#111822` → `#161f2c`), and subtle `--top-edge` top highlight. | Visual screenshot comparison | Crisp layer separation |
| **VA-08** | Zero external CDN dependencies in interactive HTML prototype (`fonts.googleapis.com`, icon CDNs, etc.). | Network / source audit | `0` external URLs |

---

## 2. Density & Responsive Layout

| ID | Criterion | Verification Method | Target |
|---|---|---|---|
| **VA-09** | Switching `Table Density` between `compact` and `comfortable` updates modal result row padding (`--row-py`: `6px` vs `10px`), font size (`12px` vs `13px`), and scenario name clamping (2-line clamp vs full wrap). | Toggle test + row height measure | Clear visual delta |
| **VA-10** | Zero horizontal document overflow (`scrollWidth <= clientWidth`) at `1440×900`, `1024×900`, and `968×800` in both underlying page and modal body. | CDP `docOverflowX` + `.fte-results-scroll` check | `0 px` overflow |
| **VA-11** | Unified `#pj-global-search` + trailing split icon fits on a **single Context Ribbon row** at `1440×900` and `1024×900` in `en`, `zh-CN`, and `zh-TW` without overlapping `Group by` or clipping `View`. | Bounding-box Y-coord comparison | Single row, `>= 0px` gap |
| **VA-12** | Resting placeholder text in `#pj-global-search` (`Filter this view…`) is fully readable without awkward mid-word truncation at `1440px` and `1024px`. | Visual inspection | No mid-word clip |
| **VA-13** | Advanced Filters panel displays **Launch-level** and **Test Item-level** zones side-by-side (`2 cols`) at `>= 860px` and stacks cleanly (`1 col`) at `< 860px`. | Resize test | Clean 2→1 transition |
| **VA-14** | Header, primary search bar, and pagination footer remain pinned while `.fte-results-scroll` scrolls smoothly through 50+ rows. | Scroll test at `900px` height | Sticky header + footer |

---

## 3. Long Names, Edge Content & Scale (`SCALE-02` / `UX-10`)

| ID | Criterion | Verification Method | Target |
|---|---|---|---|
| **VA-15** | 200-character mixed CJK + English scenario names wrap cleanly via `overflow-wrap: anywhere; word-break: normal;` without pushing `Status`, `Launch`, or `Inspect execution` off-screen. | Visual check on stress sample rows | `0` clipped buttons |
| **VA-16** | 120-character unbreakable token names (zero spaces, e.g., `VerifySettlementBatch_20261204_...`) break cleanly inside Scenario column without widening the table. | Visual + `scrollWidth` check | `0 px` overflow |
| **VA-17** | Inline **`Show details ▾`** toggle reveals full unclamped Scenario name, distinct raw name (if `hasDistinctRawName()`), full physical identity tuple `(project, launchId, itemId)`, and all Launch & Item attributes. | Click / keyboard `Space` test | Full text readable |
| **VA-18** | Identical `testCaseId` executed across 18 Launches (and repeated twice inside 1 Launch) renders as **distinct unmerged rows** with `#itemId` distinction (**`Duplicate on this page`** label — `pageDuplicateInLaunch`, never implying full-launch cardinality). | Row count + DOM key inspection | `0` merged rows |
| **VA-19** | Missing `testCaseId` renders honest `no testCaseId` muted indicator (never blank/undefined/`null`). | Visual check on missing-ID row | Honest label shown |

---

## 4. Existing Search Non-Regression (Task Amendment)

| ID | Criterion | Verification Method | Target |
|---|---|---|---|
| **VA-20** | Pressing `/` outside inputs focuses `#pj-global-search` (NOT the cross-launch modal). | Keyboard test | `activeElement.id === 'pj-global-search'` |
| **VA-21** | Typing into `#pj-global-search` filters the active Workspace table **synchronously on every keystroke** with zero network requests and updates the `Applied here` chip. | Live typing test | Instant local filter |
| **VA-22** | Focus popover beneath `#pj-global-search` uses **FR-06 non-swallowing dismissal** — clicking directly on a table row, tab, or `View` button dismisses the popover AND executes the intended click in 1 click! | Single-click outside test | `0` swallowed clicks |
| **VA-23** | Opening cross-launch modal directly (split trigger, popover empty click, `Alt+Shift+F`), typing queries, running searches, paging, and closing via `Esc` / `Close` / backdrop leaves `shared.q`, `shared.attrs`, `scopeId`, `window`, `anchorLaunchId`, and `mode` **100% unchanged**. | Before/after state snapshot diff | Deep-equal `true` |
| **VA-24** | Query handoff (`Search "{q}" across launches` / `Shift+Enter`) copies `shared.q` into modal draft **without** clearing or mutating `shared.q`. | State inspection | `shared.q` preserved |

---

## 5. Localization & Copy Quality (`en` / `zh-CN` / `zh-TW`)

| ID | Criterion | Verification Method | Target |
|---|---|---|---|
| **VA-25** | Switching locale updates `<html lang>` (`en`, `zh-CN`, `zh-HK`) so regional CJK fonts activate correctly and zero untranslated English keys leak into Chinese modes (except technical identifiers like `testCaseId`, `PB`/`TI`, `#launchId`). | Inspect all 16 states across 3 locales | `0` missing keys |
| **VA-26** | `zh-TW` uses authentic **Hong Kong FinTech register** (`項目`, `質素`, `現時`, `運行`, `略過`, `紀錄`, `耗時`, `檢視`, `搜尋`, `逾時`, `快取`) — **zero** Taiwan-specific terms (`專案`, `品質`, `目前`, `記錄檔`, `檢視表`). | Term audit across strings | 100% HK register |
| **VA-27** | Zero clearing-specific terms (`Instrument Type`, `Daily Cycle`) hardcoded as generic UI headings, filter labels, or placeholders (appear only as illustrative discovered sample data badges). | Label grep | `0` hardcoded labels |

---

## 6. Keyboard Accessibility & Reduced Motion

| ID | Criterion | Verification Method | Target |
|---|---|---|---|
| **VA-28** | Every interactive control (split trigger, popover item, query input, selects, filter toggle, chips, table rows, expand buttons, `Inspect execution`, pagination, `Close`) displays a visible `:focus-visible` ring (`--focus`). | Full `Tab` walkthrough (Light & Dark) | 100% visible rings |
| **VA-29** | Modal traps focus cleanly inside `<dialog>` and restores focus to the exact element that opened it upon `Esc` / `Close` / backdrop dismiss. | Keyboard cycle + `Esc` check | Focus restored |
| **VA-30** | `ArrowDown` / `ArrowUp` traverses result rows; `Enter` activates primary action (`Inspect execution`); `Esc` cancels in-flight search cleanly and closes modal. | Keyboard journey test | Smooth nav |
| **VA-31** | Returning from `EvidenceInspector` via **`← Back to search`** restores focus onto the previously inspected `(launchId, itemId)` row (`Last viewed` accent). | `UX-06` keyboard test | Exact row focused |
| **VA-32** | Screen-reader regions use `aria-busy="true"` during loading, `role="status" aria-live="polite"` for counts/cancel/slow (once at 2s, no per-second spam!), and `role="alert"` for errors/timeout/403/404. | DOM attribute inspection | Exact ARIA roles |
| **VA-33** | Animations (shimmer skeleton, indeterminate bar, popover transition) respect `@media (prefers-reduced-motion: reduce)`. | Emulated media test | Zero frantic motion |

---

## 7. Decision Integrity, Honesty & All 16 UI States

| ID | Criterion | Verification Method | Target |
|---|---|---|---|
| **VA-34** | All **16 base states (`S01`–`S16`)** plus **`S11b` (`K ≤ 18` fallback)**, **`S11c` (`2,000`-launch horizon)**, **`S17` (`429 search_busy` countdown)**, and **`S18` (`409 anchor_filter_modified`)** render distinctly with honest recovery actions. | State simulator walkthrough | 20 / 20 verified |
| **VA-35** | **Truncated scope (`S11`)** shows a pinned amber banner stating exact `launchesChecked` vs `totalMatchingLaunches` (`200` A+ / `18` fallback / `2,000` horizon); never looks like a complete search. | Visual inspection | Pinned & visible |
| **VA-36** | **Unknown total (`S12`)** hides `of N` / `Page X of Y` and displays `Showing start–end · More available` whenever `totalElements === null` (hash collision or inherited `iattr` post-filter); zero fabricated totals. | Text assertion | Zero fake totals |
| **VA-37** | **Timeout (`S08`, `12 s` BFF / `15 s` client)** & **API Error (`S09`, `502`)** never display `0 matching executions`. | State test | Distinct error card |
| **VA-38** | **3-tier navigation (`UX-05` / `UX-09`)**: `project-dashboard` renders **`Inspect execution`**; `inspector-or-native` (`INTERRUPTED`/`ad-hoc`/`>400th`) renders **`Open evidence`** (read-only, zero KPI/anchor mutation) + `RP↗`; `native-rp` (`DEBUG`/`IN_PROGRESS`) renders **`Open in RP ↗`** only. | Row inspection | All 3 tiers honest |
| **VA-39** | **Passed / Skipped navigation (`UX-05`)** opens `EvidenceInspector` with neutral green/amber status pill and zero misleading failure-lifecycle classification; auto-TI defect tags withheld on `SKIPPED` (`PD-DI-05`). | Inspect `PASSED` item | Neutral status |
| **VA-40** | Prototype clearly displays **`MOCK DATA · v2 REVISED (ALIGNED TO VERIFIED API CONSTRAINTS)`** banner distinguishing simulated data from live API results. | Visual inspection | Unmistakable banner |
| **VA-41** | **Removed unsupported controls audit:** Zero `Sort by duration`/`endTime`/`issueType`, zero `testCaseId` partial/contains mode (locked `Exact match`), zero multi-launch `Include DEBUG`/`Include IN_PROGRESS` checkboxes, zero dynamic facet counts (`Path E` banned). | DOM grep & dropdown check | `0` forbidden controls |
| **VA-42** | **Client constraint validation (`S13`):** Adding a 2nd multi-value `OR` Launch attribute key OR typing a literal comma `,` inside an attribute value displays preventive inline warning before submit. | Interactive validation test | Blocked cleanly |
| **VA-43** | **`ti001` (`To Investigate`) defect guard (`PD-DI-05`):** Selecting a defect chip auto-pairs `status = FAILED` with clear disclosure note. | Click `TI` chip when status=`All` | Auto-pairs `FAILED` |
| **VA-44** | **Retry duration fidelity (`RES-06`):** Retried rows show both `finalDurationMs` and `cumulativeDurationMs` (derived from `retries.length`). | Inspect row with `attemptCount > 1` | Both durations shown |
