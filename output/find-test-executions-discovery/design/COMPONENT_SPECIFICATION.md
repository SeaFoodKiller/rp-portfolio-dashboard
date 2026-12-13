# Component Specification — Find Test Executions (v2 Revised)

> **Author:** Agent A — Senior Product Designer / UI/UX Specialist  
> **Phase:** Phase 3 — **v2 Revised (Aligned to Handoff 2 Verified `service-api:5.15.6` Constraints)**  
> **Design Tokens Source:** [`tokens.css`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/tokens.css), [`base.css`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/base.css), [`project.css`](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/styles/project.css)  
> **API Contract Source:** [`HANDOFF_2_API_CONSTRAINTS.md`](../joint-review/HANDOFF_2_API_CONSTRAINTS.md) & [`QUERY_CONTRACT.md`](../engineering/QUERY_CONTRACT.md) (`reportportal/service-api@5.15.6`, `commons-dao@5.15.8`)  
> **Status Badges:** Every capability is tagged `Verified`, `Conditional`, `Unsupported` *(removed/disabled)*, or `Too Expensive` *(omitted)*. Zero `[Pending Agent B Verification]` tags remain.  
> **Domain Neutrality:** Clearing terms (`instrument_type`, `cycle_id`, `FX_SPOT`) appear strictly as illustrative discovered metadata examples — **never** as hardcoded component labels.  
> **Date:** 2026-12-05

---

## 0. Revision Changelog (v1 → v2 after Handoff 2)

| # | Component / Control | v1 Pre-Constraint Proposal | v2 Verified Specification (`service-api@5.15.6`) | Status |
|---|---|---|---|---|
| **1** | **Sort dropdown** | `Most recent`, `Oldest`, **`Duration (slowest)`**, `Scenario name (A–Z)` | **Removed `Duration (slowest)`** (and prohibited `endTime`/`issueType` — all return HTTP **`500`** PostgreSQL `GROUP BY` bug!). Verified sorts only: `startTime DESC/ASC`, `name ASC/DESC`, `status ASC/DESC` (tie-breaker `id DESC/ASC`). | `Unsupported` *(removed)* |
| **2** | **Test Case ID operator** | Exact or contains (`cnt`) | **Locked to `Exact match` only** (`filter.eq.testCaseId`; `cnt` returns HTTP **`400`**, `errorCode 40011`). Displays explicit inline `Exact match` badge + hash-collision post-filter note (`totalElements: null` → `S12` if multi-page collision dropped). | `Conditional` |
| **3** | **Multi-launch inclusion toggle** | `Include excluded / DEBUG / ad-hoc launches` | **Removed `Include DEBUG` & `Include IN_PROGRESS`** (`DefaultLaunchFilterProvider` hardcodes `mode=DEFAULT, status!=IN_PROGRESS`). Added permanent header scope pill **`Completed DEFAULT launches only`** + kept **`Include INTERRUPTED`** toggle (`incInt=1\|0`). *(Single-launch direct `launchId` lookup reaches `DEBUG`/`IN_PROGRESS`.)* | `Unsupported` *(removed)* |
| **4** | **Multi-value Launch Attr `OR`** | Unconstrained multi-value | Enforces **single-value `AND`** across up to `8` keys + **at most 1 multi-value `OR` key** (`FilterCriteriaResolver` silently drops duplicate `filter.any.compositeAttribute` params → trigger **`S13`** on ≥ 2!). Rejects literal **`,`** (`400 invalid_delimiter`). Colons **`:`** preserved (`Verified`). | `Conditional` |
| **5** | **Defect filter (`ti001`)** | Standalone multi-select | **Auto-pairs `status = FAILED`** when selecting `ti001` (`To Investigate`) or any defect subtype to prevent RP auto-TI `SKIPPED` rows leaking (`PD-DI-05`); withholds defect badge on `SKIPPED` rows. | `Conditional` |
| **6** | **Item-level attributes (`iattr`)** | Direct filter | Discloses **two constraints**: (a) RP `compositeAttribute` leaks launch attributes → BFF post-verifies `item.attributes` (`totalAccuracy: "upper_bound"`, `totalElements: null` → `S12` if dropped on multi-page); (b) **`BENCH-07`** super-linear `HAVING` latency (`2.71 s` P95 at Tier L across `180` launches) → shows calm advisory to narrow `≤ 100` launches! | `Conditional` |
| **7** | **Default scope & launch cap** | `Last 14 days` / illustrative `50` | **`14d` default** (max `90d` incl. custom range); **`200`-launch cap** (`Strategy A+`, `anchorHorizonLimit = 2,000`); **`18`-launch cap** (0-filter unconfigured project or `OPERATOR` role via Path D fallback). | `Conditional` |
| **8** | **Duplicate row badge** | `repeat in launch` | Renamed strictly to **`Duplicate on this page`** (`pageDuplicateInLaunch`) — never claims full-launch cardinality without scanning the whole launch! | `Conditional` |
| **9** | **Duration column & retries** | Single `durationMs` | Shows **`finalDurationMs`** (primary) + **`cumulativeDurationMs`** (incl. retries) inside expanded details & subtle subtitle when `attemptCount > 1` (derived from `retries.length`, since JSON omits `hasRetries`). | `Verified` / `Conditional` |
| **10** | **Row actions (3-tier)** | Binary `Inspect execution` / `Open in RP ↗` | **3-tier model:** `project-dashboard` → **`Inspect execution`** + `RP ↗`; `inspector-or-native` → **`Open evidence`** (read-only, zero anchor/KPI mutation) + **`Open in RP ↗`**; `native-rp` → **`Open in RP ↗`** (`userdebug/all` for `DEBUG`). | `Verified` / `Conditional` |
| **11** | **Dynamic facet counts** | Omitted pending Path E check | **Permanently omitted (`Too Expensive` / `Unsupported`)** — `Path E` (`/item/statistics?providerType=filter`) is **BANNED** due to critical upstream cross-project data leak (`70,821` global rows returned!). | `Unsupported` *(banned)* |
| **12** | **Contention & anchor safety** | 16 base states | Added **`429 search_busy`** (retryable with `Retry-After: 2`, enforcing `MAX_CONCURRENT_SEARCHES = 1` ingestion guard on 1-CPU DBs), **`409 anchor_filter_modified`**, and **`anchor_horizon_exceeded`** (`> 2,000`-launch horizon). | `Conditional` |

---

## 1. Component Architecture Overview

All new UI elements live strictly inside the `.pj-root` namespace using `.fte-*` classes and existing `.pj-*` / `.btn` design tokens. Zero external CSS/JS libraries.

```text
ProjectChrome (.pj-context-bar)
├── ContextualSearch (.pj-ctx-search + .fte-search-split)   ← Unified single visible search entry [Verified]
│   ├── <input id="pj-global-search"> (local shared.q, /)
│   ├── <kbd>/</kbd> (when empty)
│   ├── Split trigger button (.fte-expand-btn, 23×21px)     ← Direct blank cross-launch open
│   └── FocusPopover (.fte-handoff-pop, FR-06 non-blocking) ← Progressive "Search across launches"
├── ActiveChips (.pj-active-chips)
│   └── Optional ReturnToSearchChip (.fte-return-chip)      ← Ephemeral UX-06 return pill
└── ExecutionSearchModal (<dialog class="fte-modal">)       ← Option A Wide Modal (native showModal)
    ├── Header (.fte-head): Eyebrow · Title · Governance Tag · "Completed DEFAULT launches only" pill · Close ×
    ├── PrimarySearchBar (.fte-primary-bar): Field + Query (Exact badge on TC-ID) · Status · Time/Scope · Filters · Search
    ├── AdvancedFiltersPanel (.fte-adv-panel, collapsible)
    │   ├── Zone A: Launch-level metadata (Step 1 GET /launch — max 1 OR key, no commas, Include INTERRUPTED, optional Launch ID)
    │   └── Zone B: Test Item-level metadata (Step 2 GET /item — Defect auto-pairs FAILED, post-verified attrs, BENCH-07 hint, Retries)
    ├── ActiveFilterChips (.fte-filter-chips)               ← Removable chips (Launch · vs Item ·) + validation hint
    ├── Status & Coverage Strip (.fte-coverage-bar)         ← Progress/Cancel (2.0s slow cue) · S11 (200/18/horizon) · S12 · 429 · Summary
    ├── ResultsBody (.fte-results-scroll)                   ← Scrollable table OR empty/error state
    │   └── ExecutionResultsTable (.pj-data-table.fte-table)
    │       ├── Compact/Comfortable row (key: project:launchId:itemId, 3-tier actions)
    │       └── Optional inline expanded detail row (.fte-detail-row: final vs cumulative duration, attrs, identity)
    └── Footer (.fte-footer): Server-backed Pagination (25/50/100, max page 200) + Verified Capability Hint
```

---

## 2. Entry Point: Unified Contextual Search (`#pj-global-search` Extension)

| Property | Exact Token / Value | Notes |
|---|---|---|
| Container class | `.pj-ctx-search` | `height: 27px`, `border: 1px solid var(--line-2)`, `border-radius: 5px`, `background: var(--surface)`, `padding: 0 2px 0 7px`. |
| Width (`1440px` / `1024px`) | `clamp(176px, 17.8vw, 258px)` | Fits single Context Ribbon row at `1440px`, `1024px`, and `968px` embedded RP iframe with zero horizontal overflow. |
| Resting placeholder (`en`) | `Filter this view…` | Eliminates live placeholder truncation (`"Filter scenarios, component, t"`) and duplicated `"(/)` next to `<kbd>/</kbd>`. Full `aria-label` retained. |
| Split trigger (`.fte-expand-btn`) | `23×21px`, `border-left: 1px solid var(--line)`, multi-launch stack SVG | `aria-label="Find test executions across launches"`. Opens **blank** modal directly — `shared.q` untouched! |
| Focus popover (`.fte-handoff-pop`) | `width: 318px`, `z-index: 50`, `--surface`, `--shadow-pop` | **FR-06 non-swallowing dismissal** (zero backdrop, never `preventDefault` on outside clicks). `Shift+Enter` copies `shared.q` into an independent draft without mutating `shared.q`. |
| Local zero-match CTA | Inside table empty state | Shown only when `shared.q.trim().length > 0 && visibleItems.length === 0`. Offers **`Search "{q}" across launches →`**. |

---

## 3. Wide Modal Shell (`<dialog class="fte-modal">`)

| Property | Light Mode Value / Token | Dark Mode Value / Token | Notes |
|---|---|---|---|
| Width | `min(1160px, calc(100vw - 48px))` | Same | `1160px` at `1440px`; `976px` at `1024px`; `920px` at `968px` iframe. |
| Height | `auto` (initial `S01`) → `max-height: min(88vh, 840px)` | Same | `.fte-adv-panel` bounded to `max-height: 42vh; overflow-y: auto;` and `.fte-results-scroll` `min-height: 110px` so footer is **never** clipped! |
| Surface / Shadow / Radius | `--surface`, `1px solid var(--line-2)`, `--radius` (`10px`), `--shadow-pop` | Same (with obsidian-slate `--top-edge`) | Native `<dialog>.showModal()` focus trap + `Escape` cancel. |
| Header scope disclosure pill | `.pj-scope-tag.excluded` / muted neutral tag | Same | **Persistent visible pill:** `Completed DEFAULT launches only` *(tooltip: "Running (`IN_PROGRESS`) and `DEBUG` launches are excluded by ReportPortal cross-launch filtering. Use direct Launch ID for a single launch.")* — **`Verified` constraint (`LFLT-04`)**. |
| Execution mode indicator | Subtle quiet pill when in fallback mode only | Same | Hidden in normal `Strategy A+` (`≤ 200` launches). On 0-filter projects (`UX-08`) or `OPERATOR` role, calmly displays **`Quick scope · up to 18 launches`** (never exposes internal `"Path D"` jargon!). |

---

## 4. Progressive Disclosure: Primary Search Controls vs Advanced Filters

### 4.1 Primary Search Bar (`.fte-primary-bar`, Always Visible)

| Control | Width / Flex | Exact Anatomy | Default | Handoff 2 Status |
|---|---|---|---|---|
| **1. Query Field + Text Input** | `flex: 1 1 320px`, `height: 32px` | Compound box (`.fte-compound`). Field `<select>`: **`Scenario name`** (`op=cnt`, min 2 chars, CJK/`%`/`_`/`:` safe; optional exact toggle `op=eq`) **OR** **`Test Case ID`** (**locked `Exact match` pill** `op=eq` — `cnt` removed because RP returns HTTP `400`, `errorCode 40011`!). Hides browser-native `::-webkit-search-cancel-button` to prevent duplicate `×` buttons. | `Scenario name`, empty | `Scenario name`: **`Verified`** · `Test Case ID`: **`Conditional`** *(exact only + 32-bit hash collision post-filter)* |
| **2. Status Filter** | `width: 146px`, `height: 32px` | Multi-select status popover (or compact select in narrow layouts): `All statuses`, `Failed`, `Passed`, `Skipped`, `Interrupted` (`filter.in.status`). No dynamic counts next to options (`Path E` banned). | `All statuses` | **`Verified`** (`FLT-04`) |
| **3. Time Range Scope** | `width: 152px`, `height: 32px` | Applied to **`launch.startTime`** (`filter.btw.startTime` epoch ms): `Last 24 hours`, `Last 7 days`, **`Last 14 days` (default)**, `Last 30 days`, `Last 90 days`, `Custom dates…` (max span `≤ 90 days`, validated `fromMs <= toMs`). | `Last 14 days` | **`Verified`** (`FLT-01`, `FLT-02`) |
| **4. Advanced Filters Toggle** | `height: 32px`, `.btn` | `Icon("filter")` + `Filters` + active count pill (`.pj-tab-count` when `> 0`). | Collapsed (`false`) | **`Verified`** |
| **5. Primary Submit CTA** | `height: 32px`, `.btn.btn--primary` | **`Search`** (`min-width: 82px`). **Explicit submission ONLY** — search-as-you-type is **FORBIDDEN** to protect active ingestion throughput (`P5` Tier L: `c=1` `6.40%` vs `c=2` `27.15%` drop!). | Enabled *(requires ≥1 narrowing filter when `q` blank)* | **`Verified`** (`QRY-04`, `LAT-01..04`) |

### 4.2 Collapsible Advanced Filters Panel (`.fte-adv-panel`)
2-column grid (`1fr 1fr`, stacking `< 860px`) keeping **Launch-level** (Step 1 `GET /launch`) and **Test Item-level** (Step 2 `GET /item`) strictly separate. **Zero dynamic facet counts anywhere (`IFLT-04` banned).**

#### Zone A — **Launch-Level Metadata** *(Step 1 `GET /launch`)*
Subtitle: *"Filters completed `DEFAULT` launches before searching items. Up to 8 attributes (`AND`); **at most 1** attribute may match multiple values (`OR`). Commas (`,`) are not allowed inside values."*
- **Launch name** (`input`, `filter.cnt.name`, ≤ 200 chars) — **`Verified`** (`LFLT-03`).
- **Direct Launch ID** (`input type="number"`, optional quick jump) — routes to single-launch Path D (`27.7 ms` P95 at Tier L) and **can** reach a single `DEBUG` or `IN_PROGRESS` launch! — **`Verified`** (`LFLT-05`).
- **Auto-discovered Launch attribute selectors** *(derived from L1 `overview.launches` first + cached `/launch/attribute/keys|values`, truncated ≤ 100 values — zero hardcoded clearing labels!)* — **`Conditional`** (`META-01`, `LFLT-01`).
  - Supports toggling a **second value on at most 1 key** (e.g., `env: sit OR uat` via `filter.any.compositeAttribute`). Attempting a **2nd multi-value `OR` key** triggers inline preventive **`S13`** warning (`FilterCriteriaResolver` silently drops duplicate `filter.any.compositeAttribute` params!). — **`Conditional`** (`LFLT-02`).
- **Generic `key : value` Launch attribute adder** (allows bare tag-only values & colons `:`; rejects literal `,` inline with clear error!) — **`Conditional`** (`QRY-06`).
- **Launch status toggle:** **`Include INTERRUPTED launches`** (checkbox, default `checked`, `incInt=1|0`) — **`Verified`** (`LFLT-04`).
- **Explicitly REMOVED (`Unsupported`):** `Include DEBUG` and `Include IN_PROGRESS` multi-launch checkboxes removed (`DefaultLaunchFilterProvider.java:64-70`).

#### Zone B — **Test Item-Level Metadata** *(Step 2 `GET /item`)*
Subtitle: *"Filters individual statistical leaf executions (`hasStats=true`, `hasChildren=false`, `total=1`). Max 5 attributes."*
- **Defect classification** (multi-select chips from `overview.defectSubtypes` locators: `ti001`, `pb001`, `ab001`, `si001`, `nd001`, custom subtypes — **no facet counts**!).
  - **`PD-DI-05` Guard (`Conditional`, `IFLT-02`):** Picking `TI` (`ti001`) or any defect chip when Status is `All` or includes `Skipped` **automatically sets `Status = Failed`** and displays a subtle note: *"Paired with Failed status to exclude skipped auto-TI items."* Users can explicitly override with an honest warning disclosure.
- **Auto-discovered Item attribute selectors** *(from `/item/attribute/keys|values` only — never `/keys/all` which mixes launch keys!)* + freeform `key : value` adder (rejects literal `,`, max 5 clauses).
  - **Mandatory Inline Advisory (when ≥ 1 Item attr is active):**
    1. *Post-verification note:* `"Verified strictly against item attributes (inherited launch tags excluded; exact total may be withheld on multi-page overlaps)."` (`IFLT-01`, live `P4` proof)
    2. *`BENCH-07` latency note:* `"Item-attribute queries scan extra metadata (~2.7 s P95 at 43K cases across 180 launches). Narrowing to ≤ 100 launches speeds up results."`
- **Retry signal:** **`Had native retries only`** (`filter.eq.hasRetries=true`) — **`Verified`** (`IFLT-03`).

---

## 5. Result Presentation: Compact Physical Execution Table

### 5.1 Identity & Leaf Integrity Rules (`Verified` — 100.00% Reconciliation)
- **Unique key:** `${item.project}:${item.launchId}:${item.itemId}` — **never** `testCaseId`.
- **Leaf predicate:** `hasStats=true && hasChildren=false && statistics$executions$total=1` (+ defensive `isStatisticalLeafItem()` — eliminates empty `SUITE`/`TEST` containers!).
- **Duplicate `testCaseId` label (`RES-13`, `Conditional`):** When `pageDuplicateInLaunch === true` (≥ 2 rows **on the current page** share `(launchId, testCaseId)`), display plum dashed badge **`Duplicate on this page`** (renamed from v1's `"repeat in launch"` so it never implies full-launch cardinality!).
- **Missing `testCaseId` (`RES-03`, `Verified`):** Muted `no testCaseId`.

### 5.2 Column Spec (`1160px` at `1440px` / `976px` at `1024px`)

| # | Column | `1440px` | `1024px` | Content & Verified Rules |
|---|---|---:|---:|---|
| **1** | **Scenario** | `~420px` | `~310px` | `.pj-case-display` (`overflow-wrap: anywhere; word-break: normal;`, 2-line clamp in Compact, full wrap in Comfortable) + `[paramsLabel]`. Sub-line: `testCaseId` · `#itemId` · optional `Duplicate on this page` · optional `Last viewed` · `Details ▾` toggle. |
| **2** | **Status / Defect** | `118px` | `106px` | `.pj-pill` (`passed`/`failed`/`skipped`/`interrupted`). `.pj-def-tag` (`TI`/`PB`/`AB`/`SI`/`ND`) shown **strictly when `status === 'FAILED'`** — **always withheld (`null`) on `SKIPPED` auto-TI rows** (`PD-DI-05`). |
| **3** | **Launch & Context** | `244px` | `204px` | `#launchId` + `launch.name` (hydrated in O(1) from Step 1 — zero N+1!). Up to 3 contextual Launch attribute chips (with `+N` overflow in details) + hatched governance pill for `INTERRUPTED`, `Ad-hoc`, `Unmatched`, or `Outside newest 400`. |
| **4** | **Executed** | `104px` | `90px` | `fmtShortDateTime(startTime, dateFmt)` (`.num`, full ISO in `title`). |
| **5** | **Duration** | `94px` | `82px` | Right-aligned `.num.mono` **`finalDurationMs`**. When `attemptCount > 1` (derived from `retries.length`), displays quiet subtitle **`{n} att. · Σ{cum}`** (and full breakdown `Final vs Cumulative + Retry overhead` inside `Details ▾`!). |
| **6** | **Action (3-Tier)** | `164px` | `148px` | • **`project-dashboard`:** **`Inspect execution`** (`.btn.btn--sm`) + `RP↗`<br>• **`inspector-or-native`:** **`Open evidence`** (`.btn.btn--sm`, read-only tooltip) + `RP↗`<br>• **`native-rp`:** **`Open in RP ↗`** (`.btn.btn--sm`, `userdebug/all` for `DEBUG`) |

### 5.3 Verified Sort Options ONLY (`PAG-03`, `Conditional`)
Deterministic tie-breaker `id DESC` (or `id ASC`) is always appended server-side:
- **`Newest first`** (`startTime_desc`, default) — **`Verified`**
- **`Oldest first`** (`startTime_asc`) — **`Verified`**
- **`Scenario name (A–Z)`** (`name_asc`) — **`Verified`**
- **`Scenario name (Z–A)`** (`name_desc`) — **`Verified`**
- **`Status (A–Z)`** (`status_asc`) — **`Verified`**
- **`Status (Z–A)`** (`status_desc`) — **`Verified`**

> **Removed (`Unsupported` — HTTP `500` PostgreSQL `GROUP BY` bug in `service-api@5.15.6`):** `duration`, `endTime`, and `issueType` sorts are strictly excluded from the dropdown.

### 5.4 Server-Backed Pagination (`PAG-01`, `PAG-04`, `Verified`)
- Page sizes: `25`, **`50` (default)**, `100` (capped server-side `<= 100`).
- Max page depth: **`200`** (max offset `20,000` rows; emits `page_depth_capped` if reached).
- Count accuracy modes mapped directly to `pagination.totalAccuracy`:
  - `"exact"`: `Showing 1–50 of 1,440`
  - `"exact_within_bound"`: `Showing 1–50 of 4,280 (in newest 200 of 540 launches)` + pinned `S11` amber banner
  - `"upper_bound"` / `"unavailable"` (`totalElements: null`): **`Showing 1–50 · More available`** (never fabricates `of N`!) + pinned `S12` info banner.

---

## 6. Anti-Scope & Honesty Compliance Summary

- Zero fifth workspace / permanent nav tab.
- Zero Logical Launches, virtual Anchor Launches, Cycle dashboards, or pass-rate rollups.
- Zero user-configurable columns or saved-search CRUD UI (note: 1 one-time PM anchor filter `qi-all-default-launches` is infrastructure, not a user saved-search manager).
- Zero dynamic facet counts (`Path E` banned).
- Zero clearing-specific hardcoded labels.
- Explicit scale disclosure: verified through **Tier L (`540` launches / `43,200` cases)**; **Tier XL (`129,600`) & Stress (`300,000`) are `UNEXECUTED`**.
