# Interaction Design — Find Test Executions

> **Author:** Agent A — Senior Product Designer / UI/UX Specialist  
> **Phase:** Phase 3 — **v2 Revised (Aligned to Handoff 2 Verified `service-api:5.15.6` Constraints)**  
> **Covers:** Task Amendment Entry-Point Evaluation (`pj-global-search`), Section 7 Presentation Pattern Evaluation (3 options × 10 criteria), Keyboard Shortcut Conflict Audit, Context Preservation (`UX-07`), **3-Tier** Diagnostic Navigation (`UX-05` / `UX-09`), Return-to-Search Continuity (`UX-06`), and v1 → v2 Revision Changelog.  
> **Date:** 2026-12-05

---

## 0. Revision Changelog (v1 → v2 after Handoff 2)

| # | Area | v1 Baseline Hypothesis | v2 Verified Change (`HANDOFF_2_API_CONSTRAINTS.md`) | Status |
|---|---|---|---|---|
| **C1** | **Execution Strategy** | Abstract single cross-launch query | **Strategy A+** (`1` permanent anchor filter `qi-all-default-launches` + `GET /launch` + `GET /item?filterId=`, cap `200` launches, horizon `2,000`) + automatic **Strategy C** fallback (`K ≤ 18` launches) on 0-filter projects or `OPERATOR` role. No visible mode split except honest `S11` boundary when `> 18` launches match. | `Verified` / `Conditional` |
| **C2** | **3-Tier Navigation** | Binary `Inspect execution` vs `Open in RP ↗` | Refined to **3-tier model**: `project-dashboard` (`Inspect execution` — anchors + Inspector), `inspector-or-native` (`Open evidence` read-only without mutating `anchorRun`/KPIs + `Open in RP ↗`, covering `PASSED`/`SKIPPED`/older-than-400/excluded `DEFAULT` launches), and `native-rp` (`Open in RP ↗` only, using `userdebug/all` for `DEBUG`). | `Verified` / `Conditional` |
| **C3** | **Atomic Navigation** | Assumed sequential `setScopeId` + `setAnchorLaunchId` | Agent B confirmed `onScopeChange` (`ProjectApp.tsx:1002`) resets `anchorLaunchId`! Implementation MUST use a single atomic **`handleNavigateToExecution()`** commit + set `failScope: 'all'` when opening `PASSED`/`SKIPPED` rows in Failures. | `Conditional` |
| **C4** | **Multi-launch Scope** | Optional `Include DEBUG / ad-hoc / IN_PROGRESS` | `DefaultLaunchFilterProvider` hardcodes `mode=DEFAULT, status!=IN_PROGRESS`. Multi-launch `DEBUG` & `IN_PROGRESS` removed; replaced with permanent **`Completed DEFAULT launches only`** disclosure chip + `Include INTERRUPTED` toggle. | `Unsupported` *(removed)* |
| **C5** | **Submission & Contention** | Explicit submit (`AbortController`) | Explicit submit is now **mandatory for ingestion safety** (Tier L `P5` on 1-CPU DB: `c=1` = `6.40%` drop PASS vs `c=2` = `27.15%` FAIL). Added retryable **`429 search_busy`** (`Retry-After: 2`) queue protection + `409 anchor_filter_modified` + `launchSnapshotIds` paging stabilization. | `Conditional` |
| **C6** | **Keyboard Shortcut** | `Shift+Enter` + optional `Alt+Shift+F` (unverified) | `prototype/src/` confirmed **zero conflicts** for `Shift+Enter` and `Alt+Shift+F`. Live cross-frame `service-ui:5.15.6` iframe check logged as pre-GA Playwright gate (`NAV-06`). | `Conditional` |
| **C7** | **Scale Honesty** | Assumed up to 130K–300K | Verified empirically through **Tier L (`540` launches / `43,200` cases)**; **Tier XL (`129,600`) & Stress (`300,000`) are `UNEXECUTED`**. | `Conditional` |

---

## 1. Entry-Point Integration Evaluation (Task Amendment)

Per the **Task Amendment — Existing Search Component Integration**, we inspected [`ProjectChrome.tsx:466-478`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/components/ProjectChrome.tsx#L466-L478) (`#pj-global-search`), [`ProjectApp.tsx:415-425`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/ProjectApp.tsx#L415-L425), and [`state.ts:190-217`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/state.ts#L190-L217), and measured live geometry on `http://rp-2607.localhost:18080/portfolio/`.

### Baseline Fact: Two Fundamentally Different Interaction Models

| Dimension | Existing `#pj-global-search` (`shared.q`) | Proposed *Find Test Executions* |
|---|---|---|
| **Scope** | Single loaded context (active Anchor Launch, Compare pair, or Stability cohort of **1 Scope**) | Project-wide across **multiple physical Launches** (bounded by time/launch limit) |
| **Execution** | **Instant synchronous** client-side substring filter (`matchesSharedFilters`) | **Asynchronous server-side** explicit-submit query with progress & cancellation |
| **Side effects** | Mutates `shared.q`, URL `?q=`, recomputes KPIs, charts, facet counts, and 3×3 matrix across all 4 Workspaces (`DI-06` / `FR-02`) | **Zero mutation** of `shared.q`, `shared.attrs`, URL, KPIs, Scope, or Anchor until the user explicitly chooses `Inspect execution` |
| **Result output** | Filters rows in place inside the active Workspace | Opens temporary cross-launch results list identifying distinct `(project, launchId, itemId)` records |

### Comparative Evaluation of the Three Entry-Point Options

| Evaluation Criterion | Option 1 — Inline Scope Selector inside `pj-global-search` (`[This view ▾ \| All launches]`) | **Option 2 — Progressive `"Search across launches"` Action from `pj-global-search` *(Recommended)*** | Option 3 — Separate Permanent `Find executions` Button in Toolbar |
|---|---|---|---|
| **Single visible search entry point?** | Yes (compound box) | **Yes** — 1 visible search box in Context Ribbon; cross-launch expands progressively | No — adds a second permanent search-like control adjacent to `#pj-global-search` |
| **Live width budget (`1024px` & `968px` iframe)** | **Fails poorly:** live `#pj-global-search` is only **`164px`** at `1024px` (placeholder already clipped to `"Filter scenarios, c"`!). Embedding an `~88px` scope dropdown leaves **`<70px`** for typed text. | **Strong:** preserves compact footprint (`+24px` optional hairline-separated expand icon endcap = `188px` at `1024px`, `254px` at `1440px`, leaving `>100px` slack at `1024px` and zero wrapping!). | **Tight:** a `Find executions` button (`~124px` in `en`, `~116px` in `zh-CN`/`zh-TW`) consumes **98%** of the `126px` free slack at `1024px` and forces early row wrapping at `968px` embedded RP iframe width! |
| **First-glance discoverability (resting)** | Medium–High (scope pill visible) | **Medium–High** (via subtle trailing cross-launch icon button with tooltip + focused popover + zero-local-match inline CTA; see risk mitigation below) | **Highest** (explicit text label visible without hovering/focusing) |
| **Mode-error / scope ambiguity risk** | **High!** Users flipping the inline dropdown to `All launches` risk typing queries expecting instant filtering (or vice versa), forgetting which mode `/` activates, and confusing persistent URL `?q=` with ad-hoc modal search. | **Lowest among integrated options!** The inline input **always** performs instant local filtering. Cross-launch discovery **always** opens in its own distinct temporary modal with its own state & backdrop — impossible to confuse with local table filtering! | Low (physically separate button), though introduces the classic "which of the two search boxes do I use?" hesitation |
| **Preserves `/` shortcut unchanged?** | Risky if `/` focuses an input currently toggled to `All launches` | **100% preserved** — `/` always focuses `#pj-global-search` for instant local filtering | **100% preserved** |
| **Preserves zero mutation of `shared.q`?** | Risky — shared `<input>` value easily leaks between local `shared.q` and remote query draft | **100% guaranteed** — direct open (icon click, focus-popover click, shortcut) touches **zero** `shared.q`. Query handoff (`Search "{q}" across launches`) **copies** `shared.q` into an independent modal draft without clearing/mutating `shared.q`! | **100% guaranteed** (independent state), though loses seamless handoff when user typed in `#pj-global-search` and found 0 local matches |
| **Zero-local-match recovery (`UX-01`)** | Requires manual dropdown switch | **Seamless!** Directly offers `No matches in Launch #4241 — Search "{q}" across launches →` inside table empty state and focus popover | Requires user to re-type query manually into separate utility |
| **Subordinate to 4 Workspace tabs?** | Yes | **Yes** — visually calm, stays strictly inside Context Ribbon tools | Yes, though increases toolbar visual density |

### Recommendation: **Option 2 — Unified Contextual Search with Progressive `"Search across launches"` Escalation**

```text
Resting state inside .pj-context-bar (.pj-ctx-tools):
┌──────────────────────────────────────────────┬────┐  ┌──────────┐
│ 🔍 Filter this view…                      /  │ ⧉  │  │ ⚙ View   │
└──────────────────────────────────────────────┴────┘  └──────────┘
  ↑ Clicking input or pressing `/` ALWAYS filters        ↑ 24px quiet split trigger
    current view instantaneously (shared.q)                (title: "Find executions across launches")
                                                           opens blank modal directly with ZERO shared.q mutation

Focused state (non-blocking FR-06 popover directly below — no backdrop, never swallows outside clicks!):
┌───────────────────────────────────────────────────┐
│ Current view · Instant filter                  /  │  ← subtle caption (var(--surface-2))
├───────────────────────────────────────────────────┤
│ ⧉  Find executions across launches…   Shift+Enter │  ← if shared.q is empty
│    OR when user typed "margin call":              │
│ ⧉  Search "margin call" across launches →         │  ← copies draft; local shared.q untouched!
│    Start blank cross-launch search                │  ← quiet secondary link
└───────────────────────────────────────────────────┘

Zero-local-match recovery inside Failures / Compare / Stability empty state:
  No matching scenarios in Launch #4241 for "margin call".
  [Search "margin call" across launches →]   [Clear view filter]
```

**Why this wins:**
1. **Honors the Task Amendment directly:** Keeps **one** visible search component in `.pj-context-bar` (no redundant permanent second search bar).
2. **Fixes the existing placeholder clipping bug gently:** Shortening the resting placeholder from `"Filter scenarios, component, testCaseId… (/)"` (which clipped at `230px` and duplicated the `<kbd>/</kbd>` badge!) to `"Filter this view…"` (while retaining full `aria-label`!) makes the local scope unmistakable at both `1440px` and `1024px`.
3. **Zero silent scope change:** Typing into `#pj-global-search` *never* silently sends a cross-launch backend query. Users consciously escalate via click (`Find executions across launches…` / trailing split button / zero-match link) or `Shift+Enter`.
4. **Zero `shared.q` mutation on direct open:** Testers who want to jump straight into cross-launch search without touching `shared.q` have **three** 1-step paths: (a) click the trailing split icon button inside `.pj-ctx-search`, (b) press `/` then click `Find executions across launches…` (or press `Shift+Enter` while empty), or (c) press the optional global shortcut.
5. **Reversible fallback threshold (evidence-based honesty):** If post-implementation moderated usability testing reveals that `< 70%` of first-time testers locate cross-launch search unassisted within 10 seconds, upgrading the trailing split icon to a short text pill (`Find executions`, Option 3) at `>= 1280px` requires **zero** state, routing, or backend changes.

---

## 2. Presentation Pattern Evaluation (Section 7 — 3 Options × 10 Criteria)

We evaluated **Option A (Wide Modal)**, **Option B (Right Drawer)**, and **Option C (Command Palette)** honestly across all **10 rubric criteria** (scale: `1` = poor fit to `5` = strong fit; weights reflect actual workflow criticality from `UX-01..UX-10`).

### 2.1 Pattern Specifications Compared
- **Option A — Wide Modal:** Centered native `<dialog>` (`width: min(1160px, calc(100vw - 48px))`, `height: auto`, `max-height: min(86vh, 840px)`), dimmed backdrop `rgb(15 23 34 / 0.42)`, pinned search/filter header, scrollable compact execution table, pinned pagination footer. Progressive disclosure keeps initial empty height compact (`~360px`).
- **Option B — Right Drawer:** Slide-over native `<dialog>` (`width: min(720px, 94vw)`, `height: 100vh`) anchored to right edge, matching `EvidenceInspector` geometry (`530px`) with partial left visibility of active workspace.
- **Option C — Command Palette:** Compact top-centered overlay (`width: min(680px, 92vw)`, `max-height: 62vh`), single search input on top, stacked 2-line hit items below, minimal inline filter pills / expandable filter sheet.

### 2.2 10-Criteria Weighted Scoring Matrix

| # | Evaluation Criterion (Section 7) | Weight | Option A — Wide Modal | Option B — Right Drawer | Option C — Command Palette | Key Evidence / Reasoning |
|---|---|---:|---:|---:|---:|---|
| **1** | **Discoverability** *(affordance clarity once opened)* | 1.0 | **4.5** | 4.0 | 4.0 | Wide Modal makes the project-wide context, scope window, and primary controls immediately legible. |
| **2** | **Cognitive load** | 1.0 | **4.0** | 3.5 | **4.5** | Command Palette feels lightest for `UX-01`, but progressive disclosure keeps Wide Modal calm (only 4 primary controls shown initially; Launch/Item filters collapsed). |
| **3** | **Time to first useful result** | 1.2 | **4.2** | 4.0 | **4.5** | Adding command-palette keyboard ergonomics (`auto-focus` + `Enter` submit + `ArrowUp/Down` + `Enter` inspect) brings Wide Modal nearly level with Palette while supporting explicit submit latency honestly. |
| **4** | **Long scenario-name readability** *(`SCALE-02`, 180+ char / CJK / unbreakable)* | **1.5** | **5.0** | 2.8 | 2.5 | At `1440px`, Wide Modal (`1160px`) allocates **`~420–480px`** to Scenario Name alongside Status, Launch, Attrs, Date, Duration, Defect, and CTA. Right Drawer (`720px`) & Palette (`680px`) force tall 5–6 line wraps or drop columns! |
| **5** | **Keyboard accessibility** | 1.0 | **4.8** | 4.5 | **5.0** | Native `<dialog>.showModal()` guarantees built-in focus trap, `Escape` dismissal, and `prevFocusRef` restoration (identical to `EvidenceInspector.tsx`). |
| **6** | **Multi-filter usability** *(`UX-02/03/04`, Launch vs Item separation)* | **1.5** | **5.0** | 3.2 | 2.0 | Wide Modal cleanly places **Launch-level metadata** and **Test Item-level metadata** side-by-side (`1fr 1fr` grid `>=900px`) — visually unmistakable! Right Drawer/Palette must stack vertically, consuming >50% of viewport height before showing results. |
| **7** | **Visual interruption** *(inverse — lower interruption scores higher)* | 0.8 | 3.0 | **4.2** | 3.8 | Wide Modal dims underlying single-launch workspace. **Crucial nuance:** dimming is *semantically desirable* here because it signals "you are searching the whole project, NOT filtering the table behind you." |
| **8** | **Compatibility with existing Dashboard** | **1.2** | **4.8** | **2.2** | 3.8 | **`EvidenceInspector` ALREADY occupies the Right Drawer (`530×900px`!)**. Option B creates right-edge spatial collision (double-stacked drawers or jarring swap-in-place). Wide Modal sits orthogonally and hands off cleanly to the right-edge Inspector! |
| **9** | **Navigation continuity** *(`UX-05` + `UX-06` inspect & return)* | 1.2 | **4.6** | 3.5 | 3.2 | Modal closes → right drawer `EvidenceInspector` slides open with `← Back to search` → restores modal page/scroll/row focus seamlessly. Palette feels awkward preserving page 3 of 18-instrument pagination. |
| **10** | **Responsive behavior** *(`1440px`, `1024px`, `968px` iframe)* | 1.0 | **4.4** | 3.6 | 4.2 | Wide Modal smoothly scales (`calc(100vw - 48px)` → `976px` at `1024px`, `920px` at `968px` iframe), collapsing Launch/Item filters to 1 column at `<860px` and condensing secondary columns gracefully. |
| | **Weighted Total (max 57.0)** | **11.4** | **51.1 / 57.0 (89.6%)** | **39.2 / 57.0 (68.8%)** | **40.2 / 57.0 (70.5%)** | **Clear winner: Option A — Wide Modal** *(with Command-Palette keyboard ergonomics)* |

### 2.3 Why Option B & Option C Were Rejected (and What We Borrowed)
- **Why Right Drawer (Option B) loses:** Directly collides with the existing `530px` `EvidenceInspector` slide-over drawer (verified in `06_evidence_inspector_light_1440.png`) and starves horizontal table columns needed to compare 18 sibling matrix runs (`UX-03`) with 180-char scenario names (`UX-10`).
- **Why Command Palette (Option C) loses:** A compact 680px palette *strongly primes* users to expect instant keystroke-by-keystroke search-as-you-type (dangerous if ReportPortal API queries take `1–3s`!) and breaks down visually on combined Launch-level + Item-level filtering (`UX-02`, `UX-04`), completeness banners (`S11`/`S12`), and multi-page pagination (`S05`).
- **What we *borrowed* from Option C into Option A:** Compact initial height before first search, immediate focus in the query input, `Enter` submission, `ArrowUp`/`ArrowDown` row selection, `Enter` to `Inspect execution`, and `Esc` instant dismissal — **speed of a command palette, clarity of a precision editorial table**.

---

## 3. Keyboard Shortcut Conflict Audit

### Existing Shortcuts Verified in Repository (`prototype/src/`)
A full repository `grep` for `keydown` / `onKeyDown` confirmed the Project Dashboard only binds:
- `/` (`window`, `ProjectApp.tsx:418`): Focus `#pj-global-search` (guarded: `!inspectorTarget && !/input|textarea|select/i.test(el?.tagName)`).
- `Escape` (`document` / `<dialog>`): Dismiss `View` popover (`ProjectChrome.tsx:140`), `FilterMenu` (`primitives.tsx:299`), `EvidenceInspector` (`EvidenceInspector.tsx:125`).
- `Enter` / `Space`: Activate clickable table rows, SVG timeline/duration points, and buttons.

### Candidate Shortcut Conflict Matrix

| Candidate Shortcut | Existing App Conflict? | Browser / OS Conflict? | Embedded RP Iframe Risk? | WCAG 2.1 SC 2.1.4 (Char Key)? | Verdict |
|---|---|---|---|---|---|
| `/` *(bare)* | **YES** — focuses `#pj-global-search` | Firefox Quick Find *(already handled)* | Works when iframe focused | Legacy existing | **KEEP STRICTLY for local `#pj-global-search`!** |
| **`Shift + Enter`** *(while `#pj-global-search` focused)* | **None** | **None** across Chrome, Edge, Firefox, Safari (macOS/Win/Linux) | **None** (input already has iframe focus!) | **Compliant** (only active on focused component + modifier!) | **RECOMMENDED PRIMARY ESCALATION** |
| **`ArrowDown` → `Enter`** *(while `#pj-global-search` focused)* | **None** | **None** | **None** | **Compliant** | **RECOMMENDED SECONDARY (inside focus popover)** |
| `Ctrl+F` / `Cmd+F` | None | **SEVERE** — native browser Find in Page | Captured by host | Compliant | **REJECTED** |
| `Ctrl+K` / `Cmd+K` | None | **CONFLICT** — Chrome/Edge/Firefox omnibox/search bar focus (Win/Linux `Ctrl+K`, Firefox `Cmd+K`) | Frequently intercepted by host browser if iframe unfocused | Compliant | **REJECTED as default** *(prompt prohibits browser-conflicting shortcuts)* |
| `Ctrl+Shift+K` | None | **SEVERE** — Firefox Web Console | Captured | Compliant | **REJECTED** |
| `Ctrl+Shift+F` / `Cmd+Shift+F` | None | **SEVERE** — Safari reader/fullscreen, Chrome DevTools search | Captured | Compliant | **REJECTED** |
| Bare `f` or `s` *(outside inputs)* | None | None | Low | **FAILS WCAG 2.1.4** (collides with NVDA/JAWS browse mode: `f` = next form field!) | **REJECTED** |
| `?` (`Shift+/`) | None | Universal convention for *Keyboard Shortcuts Help*, not search | Low | Borderline | **REJECTED** |
| **`Alt + Shift + F`** *(outside inputs)* | **None** *(verified in `prototype/src/`)* | None in Chrome/Safari/Firefox/Edge (guard against macOS `Option+Shift+F` inside text inputs where it types `Ï`) | Works when iframe focused *(verify live cross-frame `service-ui:5.15.6` in pre-GA Playwright — `NAV-06`)* | **Compliant** (uses 2 non-printable modifiers) | **OPTIONAL DIRECT GLOBAL LAUNCHER** (`Conditional`) |

### Full Keyboard Navigation Map Inside the Open Modal
- **On open:** Focus moves directly into `#fte-query-input` (text selected if pre-seeded from `pj-global-search` so typing immediately replaces or `Enter` submits right away).
- **`Enter`** *(in query input or filter input)*: Executes explicit cross-launch search (cancels any prior in-flight query cleanly).
- **`Tab` / `Shift+Tab`:** Cycles cleanly inside `<dialog>` (native modal focus trap — never leaks to dimmed workspace behind!).
- **`ArrowDown` / `ArrowUp`** *(on result rows `tbody tr`)*: Moves keyboard focus row-by-row through the current page (`ArrowDown` from last row stays or focuses `Next` button clearly; `Home` / `End` jump to first/last row).
- **`Enter`** *(on focused result row)*: Triggers primary action (`Inspect execution` for eligible rows; opens native RP confirmation/link for excluded rows).
- **`Space`** *(on row expand toggle button)*: Expands/collapses inline full scenario name + full Launch/Item attribute drawer row.
- **`Escape`:**
  1. If a nested dropdown inside the modal is open → closes the dropdown only.
  2. Otherwise → aborts any in-flight search request cleanly, closes the modal, **without mutating underlying diagnostic context**, and restores focus to the exact trigger element (`prevFocusRef`).

---

## 4. State Isolation & Context Preservation (`UX-07`)

Cross-launch search state lives in an **isolated React state container** (e.g., `useExecutionSearch` hook scoped to `activeProject`), completely decoupled from `ProjectApp`'s analytical state:

| Existing State Slice (`ProjectApp.tsx`) | Touched on Open? | Touched on Type/Filter/Submit/Page? | Touched on Cancel / Close? | Touched on `Inspect execution` (`UX-05`)? |
|---|---|---|---|---|
| `shared.q` & `shared.attrs` | **NO** | **NO** | **NO** | **NO** *(unless user explicitly clears conflicting view filter — never wiped silently!)* |
| `scopeId` (Stream / Scope) | **NO** | **NO** | **NO** | **YES** — *only* if target launch belongs to a different valid Scope (toast notifies!) |
| `windowOpt` | **NO** | **NO** | **NO** | **NO** *(or gentle notice if anchor is outside window; existing historical anchor logic keeps KPI pinned to `currentRun`!)* |
| `groupBy` | **NO** | **NO** | **NO** | **NO** |
| `anchorLaunchId` | **NO** | **NO** | **NO** | **YES** — sets to `target.launchId` if qualified & different from `currentRun` |
| `currentBaseline` / `anchorBaseline` | **NO** | **NO** | **NO** | Derived via existing unmodified baseline rules! |
| `mode` (active Workspace) | **NO** | **NO** | **NO** | **YES** for qualified `FAILED` (`failures`); preserves neutral view (`failScope='all'` or current mode) for `PASSED`/`SKIPPED` |
| `failuresLocal` / `compareState` | **NO** | **NO** | **NO** | Only adjusts `failScope` if needed to avoid hiding selected item; **never** resets saved Compare pair! |
| Hash URL (`?scope=&q=&f=...`) | **NO** | **NO** | **NO** | Updated via existing `ProjectApp` URL sync *only* after intentional navigation |
| Separate `fteAbortRef` (`AbortController`) | Idle | Dedicated controller | Immediately `.abort()` on close | Idle (previous results cached in memory for `UX-06`) |

**Project Switch / Auth Invalidation Rule (`PD-DI-31` / `PD-DI-32`):** Inside `switchProjectSafely()` and `handleFatalAuthOrForbidden()`, immediately call `fteAbortRef.current?.abort()` and **wipe** the entire cross-launch search draft, results, and `Return to search results` cache so results from Project A can **never** leak into Project B or survive a `401`/`403`.

---

## 5. Three-Tier Diagnostic Navigation & Non-Governed Eligibility (`UX-05` & `UX-09`)

Per **Handoff 2 (`NAV-01..05`)** and `QUERY_CONTRACT.md` §4.4, `ensureLaunchSummary()` (`service.ts:380`) **does** support opening read-only `EvidenceInspector` logs for older (`> 400th`) and excluded `DEFAULT` launches (`INTERRUPTED`, `adhoc`, `obs:unmatched`) **without** modifying `anchorRun` or governed KPIs, whereas naive `setAnchorLaunchId` on excluded/older launches silently falls back to `currentRun` (`ProjectApp.tsx:567-573`). Additionally, `onScopeChange` (`ProjectApp.tsx:1002`) resets `anchorLaunchId` — so implementation MUST route via an **atomic `handleNavigateToExecution({ scopeId, launchId, itemId, status, kind })`** callback.

| Tier (`navigation.kind`) | Eligibility Condition (`Verified`) | Primary Row Action | Secondary Action | Workspace / Anchor Effect |
|---|---|---|---|---|
| **Tier 1: `project-dashboard`** | `launch.mode === 'DEFAULT'`, `qualified === true`, AND `launchId` within newest `400` L1 `overview.launches` *(for `FAILED` leaves; or `PASSED`/`SKIPPED` when anchoring with `failScope: 'all'`)* | **`Inspect execution`** | `RP ↗` | Atomic `handleNavigateToExecution()`: sets `scopeId` (if different), `anchorLaunchId = launchId`, `mode = 'failures'`, `failScope = status === 'FAILED' ? 'failed' : 'all'`, opens `EvidenceInspector`. |
| **Tier 2: `inspector-or-native`** | `launch.mode === 'DEFAULT'` AND (`qualified === false` [`INTERRUPTED`, `adhoc`, `obs:unmatched`] **OR** older than newest `400` L1 window **OR** non-anchoring `PASSED`/`SKIPPED` preview) | **`Open evidence`** | **`Open in RP ↗`** | **Zero mutation** to active `scopeId`, `anchorRun`, or governed KPIs! Opens `EvidenceInspector` read-only with explicit `"Excluded from KPIs"` / `"Outside newest-400 loaded window"` banner. |
| **Tier 3: `native-rp`** | `launch.mode === 'DEBUG'`, `launch.status === 'IN_PROGRESS'` *(via single-launch `launchId` lookup)*, or evidence-ineligible items | **`Open in RP ↗`** | *(none)* | Opens exact deep link in new tab via `pathNames.itemPaths[]` (`userdebug/all` route for `DEBUG` launches). **Zero** workspace mutation. |

```mermaid
flowchart TD
    A["User clicks primary action on result row (project, launchId, itemId)"] --> B{"navigation.kind\n(Verified Handoff 2 §4.4)"}
    B -->|"Tier 1: project-dashboard\n(qualified DEFAULT in newest 400)"| C{"Item status?"}
    C -->|"FAILED leaf"| D["Save search snapshot (UX-06)\nClose modal\nAtomic handleNavigateToExecution()\nscopeId + anchorLaunchId + failScope='failed'\nOpen EvidenceInspector(launchId, itemId)"]
    C -->|"PASSED / SKIPPED leaf"| E["Save search snapshot (UX-06)\nClose modal\nAtomic handleNavigateToExecution()\nfailScope='all' (never hides row!)\nOpen EvidenceInspector — neutral status pill!"]
    B -->|"Tier 2: inspector-or-native\n(INTERRUPTED / ad-hoc / unmatched /\nolder than newest 400 DEFAULT)"| G["Save search snapshot (UX-06)\nClose modal\nOpen read-only EvidenceInspector\nExplicit 'Excluded / Outside L1' banner\nActive Scope & anchorRun UNCHANGED!"]
    B -->|"Tier 3: native-rp\n(DEBUG / IN_PROGRESS / ineligible)"| H["Open in RP ↗ (new tab)\nExact pathNames.itemPaths[] URL\nuserdebug/all for DEBUG\nWorkspace UNCHANGED"]
    D --> I{"HTTP 404/410 on load?"}
    E --> I
    G --> I
    I -->|"Yes (target_not_found)"| J["State S14: Honest 'Unavailable' notice\nMark row stale · Never substitute sibling ID\nOffer 'Back to search' + 'Re-run search'"]
    I -->|"No (200 OK)"| K["State S15: EvidenceInspector open\nwith '← Back to search' header button\n+ brief toast if Scope switched"]
```

**Note on `launchSnapshotIds` (Paging Stability — `UX-06`):** When returning to search results and flipping to a subsequent page (`page >= 2`), the client passes the original `launchSnapshotIds` list captured on Page 1 so newly completing launches do **not** cause SQL `OFFSET` drift or duplicate rows (`0` duplicates verified across `145` Tier L pages!).

**Critical Safeguard on `shared.q` Collision During `UX-05`:** Because `EvidenceInspector` opens *directly* on `(launchId, itemId)` via `inspectorTarget`, even if the user previously had an unrelated `shared.q` filter in the workspace behind it, the Inspector **always** displays the exact chosen execution immediately! Behind the drawer, the existing `.pj-active-chips` row remains transparently visible so the user can see and remove their own `shared.q` if desired — never silently erased.

---

## 6. Return-to-Search Continuity (`UX-06`)

Testers investigating a failure across 18 matrix runs (`UX-03`) typically inspect **3 to 5 executions in sequence**. To make that effortless without opening 5 browser tabs:

1. **Snapshot Trigger:** Captured strictly in ephemeral in-memory state (NOT `localStorage`, NOT a saved-search store — no cross-session persistence, no saved-search management per §4.3!) at the moment the user clicks `Inspect execution`.
2. **Snapshot Payload:**
   - Active `project` slug (verified against current `activeProject` before restoring!)
   - Submitted `draft` query fields (`field`, `value`, `statuses`, `timeScope`, `launchAttrs`, `itemAttrs`, `defectTypes`, `launchName`, `sort`)
   - UI disclosure flag (`advancedOpen: boolean`)
   - Current page (`page`, `pageSize`), returned `items`, `coverage`, `pagination`, `fetchedAt` timestamp
   - `scrollTop` inside `.fte-results-scroll`
   - `lastInspectedKey` (`${project}:${launchId}:${itemId}`)
3. **Two Clean Return Affordances:**
   - **Inside `EvidenceInspector` header** (highest speed — 1 click!): quiet button **`← Back to search`** positioned beside `Close ×` (using existing `Icon name="back"`).
   - **In Context Ribbon `.pj-active-chips` row** (after closing `EvidenceInspector` to peek at the underlying Failures table or Timeline): subtle dismissible pill **`← Return to search results (p. 3) ×`** (uses `.pj-chip` wash styling).
4. **Restored State (`S16`):** Re-opens the Wide Modal **immediately** (0 ms latency — no surprise auto-refetch that could shift pagination rows during active triage!), highlights the last inspected row with a subtle `3px` `--slate` left bar + `Last viewed` caption, restores keyboard focus onto that row (so `ArrowDown` → `Enter` immediately opens the *next* execution!), and shows a quiet **`Cached results from HH:MM · Refresh`** link in the summary strip.
