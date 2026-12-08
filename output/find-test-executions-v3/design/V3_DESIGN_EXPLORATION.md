# Find Test Executions — V3 Interaction Design Exploration & Rationale

> **Stage:** Stop Point 1 (Pre-Implementation Design Exploration — **ZERO production files modified**)  
> **Owner:** UI/UX Designer Agent (ReportPortal Quality Intelligence)  
> **Baseline:** `v0.5.7` (`v1.1-product-craft` · `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`) · Upstream `service-api@5.15.6`  
> **Date:** 2026-12-05  
> **Status:** Ready for Independent UX Verification & Human Acceptance Review *(neither executed yet; awaiting explicit user confirmation)*

---

## Prototype Deliverables (100% Offline, `file://` & `http://` Compatible)

All prototype files live under `output/find-test-executions-v3/prototype/` with **zero external CDN URLs, fonts, or ES-module CORS requirements**:

| File | Purpose |
|---|---|
| [`prototype/index.html`](../prototype/index.html) | Clean V3 Launcher & Comparison Hub (inline SVG architecture schematics, V2→V3 fix summary, quick acceptance guide, Light/Dark & `en-GB`/`zh-CN`/`zh-TW` deep-link pass-through) |
| [`prototype/option-a-workspace-sheet.html`](../prototype/option-a-workspace-sheet.html) | **Option A (Recommended):** Full-Viewport Workspace Overlay + Collapsible Left Filter Rail + Right Slide-Over Evidence Inspector |
| [`prototype/option-b-split-drawer.html`](../prototype/option-b-split-drawer.html) | **Option B:** 100% Full-Width Results Canvas + Floating Query Header + Left Slide-Over Filter Drawer + Live Docked Side-by-Side Split Inspector (`≥1380px`, overlay fallback `<1380px`) |
| [`prototype/option-c-command-focus.html`](../prototype/option-c-command-focus.html) | **Option C:** Edge-to-Edge Modal Sheet (`min(96vw, 1720px) × 94vh`) + Compact Horizontal Facet Pill Popovers + Full-Height 2-Column Detail Sub-View |
| [`prototype/shared-tokens.css`](../prototype/shared-tokens.css) | Shared `v0.5.7` Precision Editorial Slate design tokens, Dashboard chrome, Launch vs Case tag tokens, density modes, `SCALE-02` wrapping, and Evidence Inspector styles |
| [`prototype/shared-data.js`](../prototype/shared-data.js) | Deterministic seeded mock dataset covering `clearing` (28 launches / 324 simulated rows) and `payments-api` (23 launches / 154 simulated rows) |
| [`prototype/shared-i18n.js`](../prototype/shared-i18n.js) | Complete 278-key localisation dictionary (`en-GB`, `zh-CN`, `zh-TW` using `zh-HK` FinTech register matching `prototype/src/i18n/intl.ts`) |
| [`prototype/shared-engine.js`](../prototype/shared-engine.js) | Shared query engine, tag validation, draft-vs-applied diffing, abort/cancel epoch guard, session expiry & edge-state simulator, and exact 6-point return controller |

Supported URL query parameters across Options A, B, and C for reproducible review and screenshot capture:
`?view=dashboard|search`, `?project=clearing|payments-api`, `?theme=light|dark`, `?locale=en|zh-CN|zh-TW`, `?density=compact|comfortable`, `?filters=open|closed`, `?page=1|2|3`, `?preset=flagship|page3|tcid|empty|historical|long|interrupted|defaultEmpty`, `?state=normal|slow|partial_cap|path_d_unconfigured|err_409_deleted|err_409_modified|path_d_operator|err_429|err_410|err_504|err_502|err_403_revoked`, `?harness=open|collapsed`, `?popover=status|window|lattr|iattr` *(Option C)*.

---

## 1. Root-Cause Critique: Why V2 Failed Human Acceptance

Direct visual audit of the four V2 prototype captures (`output/find-test-executions-discovery/design/screenshots/proto_v2_*.png`) against five live `v0.5.7` captures (`01_overview_clearing_light_1440.png` .. `06_evidence_inspector_light_1440.png`) exposed **six structural flaws**:

| # | Flaw | V2 Screenshot Evidence | Contrast with Live `v0.5.7` | V3 Resolution |
|---|---|---|---|---|
| **1** | **Filters crushed the results table vertically** | `proto_v2_dark_zhTW_1440.png`: Expanding the two-column top filter slab consumed ~420 px (~58% of the modal body), leaving only **~1.5 visible rows** at `1440×900` (and `< 1` row at `1280×720`). | `02_failures_clearing_light_1440.png`: Left Facets rail runs **beside** the table, preserving **14+ visible rows** continuously. | Eliminated vertical top filter slabs across all 3 options (Left Rail in A, Floating Left Drawer in B, Horizontal Pill Popovers in C). |
| **2** | **Wasted horizontal viewport on desktop screens** | `proto_v2_light_1440.png`: Centered narrow modal threw away ~280 px at `1440px` (and ~600+ px at `1728–1920px`), compressing titles and forcing multi-line tag wrapping. | `02_failures_clearing_light_1440.png` uses `width: min(1760px, calc(100% - 40px))`. | Options A & B use 100% viewport width; Option C expands to `min(96vw, 1720px) × 94vh`. |
| **3** | **Internal backend jargon leaked into UI copy** | `proto_v2_dark_zhTW_1440.png` displayed amber essay warning mentioning `跨 180 次運行的寬泛查詢 P95 約 2.7 s` and backend double-verification mechanics; `proto_v2_busy429_1024.png` explained `within ≤ 10% overhead on single-CPU databases (HTTP 429)`. | `01_overview` & `02_failures` use crisp, calm, domain-neutral executive microcopy. | Rewrote all 260 strings in plain language. Zero tuning numbers (`P95`, `HAVING`, `single-CPU`, `Path D`) in primary user chrome. |
| **4** | **Transient errors wiped out the results table** | `proto_v2_busy429_1024.png`: `429 search_busy` replaced the entire results area with a blank card, destroying visual reference to what the user was already reading. | Non-destructive inline status strips preserve existing data. | `429`, `409`, `410`, `504`, `502`, and `Cancelled` render as calm inline banners **above the preserved results table**. Only `403` permission revocation clears cached results and detail immediately (security invariant). |
| **5** | **Heavy repeated `Inspect execution` buttons** | `proto_v2_light_1440.png` & `proto_v2_fallback18_light_1440.png`: Every row carried a wide bordered `Inspect execution` button (`~135px` dead repetition). | `02_failures_clearing_light_1440.png`: Scenario title itself is the direct clickable action; only a quiet `RP ↗` link sits at far right (`~44px`). | Replaced repeated button column with semantic `<button class="fte-row-link">` scenario titles + compact `RP ↗` link. |
| **6** | **Row clicks mutated Dashboard anchor/scope** | V2's primary action navigated out of search and switched the Dashboard's Anchor Launch & Scope, forcing users to rebuild diagnostic context when inspecting a single cross-launch execution. | `06_evidence_inspector_light_1440.png` inspects item evidence in place without disrupting the workspace behind it. | Clicking any row opens the reused **Evidence Inspector** directly inside the search surface. Underlying Dashboard `Workspace`, `Scope`, `Anchor Launch`, `Baseline`, and `shared.q` remain **100% frozen and intact**. |

---

## 2. Design Principles & Exact Token Mapping (`v0.5.7`)

V3 preserves the **Precision Editorial Slate** aesthetic directly from `prototype/src/styles/tokens.css`, `project.css`, and `detail.css`:

- **Results-first vertical economy:** Keep headers slim (`42–48px`), summary bars crisp (`33–34px`), and rows compact (`--row-py: 6px` in Compact default, `10px` in Comfortable).
- **Subordinate temporary utility:** Cross-launch search is *never* a 5th permanent navigation tab. It launches progressively from the existing `#pj-global-search` (`Option 2` pattern: trailing split icon button + calm focus popover + `Shift+Enter` + `Alt+Shift+F` + zero-local-match recovery CTA) while preserving `/` for instant synchronous local filtering (`shared.q`).
- **Unmistakable two-level tag grammar:**
  - **Launch tags (`lattr`):** Slate-cobalt tonal family — Light `--ltag-fg: #1f4468`, `--ltag-bg: #edf3f9`, `--ltag-badge-bg: #274e75`; Dark `--ltag-fg: #a4c8ef`, `--ltag-badge-bg: #2e5885`. Prefixed with explicit scope pip `Launch` / `运行` / `運行` (and micro-pip `L`/`运`/`運` inside table rows).
  - **Case tags (`iattr`):** Plum-indigo tonal family (extending existing `--plum: #5b4578` from `tokens.css`) — Light `--itag-fg: #4e386d`, `--itag-bg: #f3eff9`, `--itag-badge-bg: #5b4578`; Dark `--itag-fg: #d4bef4`, `--itag-badge-bg: #5a417c`. Prefixed with `Case` / `用例` (`C`/`例` inside rows).
  - Both colour *and* explicit text prefix encode tag scope so distinction never relies on colour alone (WCAG 1.4.1).
- **Unmistakable Draft vs Applied state:**
  - Zero queries run while editing inputs or toggling filters.
  - Applied chips render with solid borders; **pending additions** render with **dashed amber borders** (`--draft-border: rgb(168 113 24 / 0.55)`); **pending removals** render dimmed with strikethrough and a one-click `↺` restore trigger.
  - Whenever `draft ≠ applied`, an `Unapplied changes` badge (`data-testid="fte-dirty-indicator"`), amber pulse dot on `Search`, and `Discard draft` button appear automatically.
- **Core `tokens.css` palette reuse:**
  - Light canvas `--bg: #f6f6f3`, `--surface: #ffffff`, `--sunken: #efefe9`, `--ink: #162333`, `--btn-primary-bg: #172638`, `--slate: #2f5478`, `--critical: #963c35`, `--attention: #785214`, `--green: #24654b`, `--plum: #5b4578`, `--log-bg: #14202d`.
  - Dark canvas `--bg: #0b1017`, `--surface: #111822`, `--surface-2: #161f2c`, `--ink: #e8eef5`, `--btn-primary-bg: #2e5684`, `--slate: #7ca8d8`, `--critical: #f3958c`, `--attention: #e7b865`, `--green: #6bc496`, `--plum: #cbb0ef`, `--log-bg: #080d14`.
- **`SCALE-02` Long-Token Wrapping:** Every scenario title, `testCaseId`, tag text, and suite path enforces `min-width: 0; overflow-wrap: anywhere; word-break: normal` so unbreakable Cucumber scenario names and embedded URLs wrap cleanly with zero horizontal scrollbar overflow.
- **Explicit Domain Neutrality:** Zero clearing-specific terms (`instrument_type`, `cycle_id`, `Daily Cycle`) are hardcoded into product chrome or labels. Switching to `payments-api` proves every control adapts seamlessly to flat generic web/API tags (`branch`, `service`, `image:sha256:9f86d0`, bare tags `smoke`, `webhook`, `pci-scope`).

---

## 3. Three Distinct Operable Architectures

### Option A — Workspace Sheet + Collapsible Left Filter Rail + Right Slide-Over Inspector *(Recommended)*
- **File:** `prototype/option-a-workspace-sheet.html`
- **Structure:** Full-viewport overlay pinned beneath a crisp `26px` Dashboard Context Pin Strip (`Dashboard preserved · clearing · Failures · Anchor #4235 · Baseline #4234 · Local filter: none`). Single-row `48px` header pairs the segmented text search bar (`Scenario name` | `Test Case ID`) with `Search`, collapsible `Filters (N)` toggle, theme/density/locale controls, `Reset all`, and `Close ×`.
- **Filter Rail (`278px` at `≥1341px`, `252px` at `1280px`, `234px` at `≤1120px`):** Directly echoes the `v0.5.7` `Failures` left-rail Facets muscle memory. Divided into three scannable blocks (`Status & window`, `Launch criteria & tags` with slate-cobalt left bar, `Case criteria & tags` with plum-indigo left bar) that scroll independently with a **sticky bottom `Search` / `Discard draft` bar**.
- **Estimated Vertical Budget (Compact density, `~44–46px` single-line row, filter rail OPEN, harness collapsed):**
  - `1280×720`: `720 - 26 (ctx) - 48 (hdr) - 30 (chips) - 34 (summary) - 29 (thead) - 42 (footer) = ~511 px` table body → **~10–11 visible rows** *(~10 with 30px mock bar open)*.
  - `1440×900`: `~691 px` table body → **~14–15 visible rows**.
  - `1728×1117`: `~908 px` table body → **~19–20 visible rows**.
  - `1920×1080`: `~871 px` table body → **~18–19 visible rows**.
  - `125%` zoom on `1440×900` (`~1152×720` CSS px): rail slims to `252px`, still **~10 visible rows**, collapsible to 100% width in 1 click.
- **Detail & Return Flow:** Clicking a scenario name slides open the reused **Evidence Inspector** (`clamp(480px, 47%, 700px)`) over a soft scrim on the right, keeping the highlighted row visible on the left for spatial continuity. Prominent **`← Back to search results`** button (plus `↑ Prev` / `↓ Next` row stepper) returns immediately with zero re-fetch.
- **Strengths:** Lowest learning curve (matches `Failures` workspace); Launch and Case tag controls stay simultaneously visible *while* scanning full vertical results; sticky rail footer guarantees users never miss unapplied drafts; cleanly collapsible when pure browsing is desired.
- **Weaknesses:** Slightly narrower table width when the rail stays pinned open (mitigated by clean 5-column grouping combining Launch + inline micro-tags and Executed + Duration).

### Option B — Full-Width Canvas + Floating Left Filter Drawer + Docked Side-by-Side Split Inspector
- **File:** `prototype/option-b-split-drawer.html`
- **Structure:** Full-viewport framed canvas with **zero permanent side rail** by default, devoting 100% horizontal width to a spacious **8-column table** (`Scenario`, `Test Case ID`, `Status`, `Launch`, `Tags`, `Executed`, `Duration`, `RP ↗` on `≥1380px`). An elevated floating query card (`54px`) exposes inline quick `Status` and `Window` dropdowns beside a `Filters (N)` trigger.
- **Filter Drawer (`344px` floating card sheet):** Slides out on the left edge over a soft translucent scrim — **0 px vertical table height lost**. Closes via `Esc`, outside scrim click, `×`, or `Apply & search`.
- **Signature Detail Pattern (Adaptive Split View):**
  - At **`≥1380px`** (`1440×900`, `1728×1117`, `1920×1080`), clicking any scenario name transitions into a **live Master–Detail Split View**: compact scrollable triage list on the left (`clamp(440px, 41%, 590px)`) highlighting the active row with a `3px` slate bar + full-height **docked Evidence Inspector** on the right. Testers can click through 3+ failures in a row without repeatedly opening/closing overlays — and can toggle `Overlay / Split view` at any time.
  - At **`<1380px`** (`1280×720` or `125%` browser zoom), gracefully drops to a crisp right **overlay drawer** so neither pane feels squeezed.
  - Clicking **`← Back to search results`** (or `Esc`) exits detail, restores the full-width 8-column table, restores exact `scrollTop`, and focuses the exact scenario button just inspected.
- **Strengths:** Widest default table columns; unbeatable velocity when triaging 3–10 consecutive failures on Page 3 on wide desktop monitors; clean responsive fallback.
- **Weaknesses:** Opening the floating left filter drawer temporarily overlaps the left edge of the scenario names while actively editing tags; switching between full table and compact split list introduces a subtle spatial re-flow when entering/exiting detail.

### Option C — Edge-to-Edge Modal Sheet + Compact Pill Popovers + 2-Column Detail Sub-View
- **File:** `prototype/option-c-command-focus.html`
- **Structure:** Shows how V2's modal sheet concept succeeds once V2's fatal height bug is fixed: expands to `min(96vw, 1720px) × min(94vh, calc(100vh - 20px))` over a gently blurred dimmed Dashboard backdrop so the surrounding Dashboard rim visually reinforces *"temporary overlay, not a 5th workspace"*.
- **Horizontal Facet Pill Bar (`38px`):** Completely deletes V2's 420 px vertical filter slab and replaces it with four compact interactive pills (`Status ▾`, `Window ▾`, cobalt `Launch · Launch tags ▾`, plum `Case · Case tags ▾`) plus inline active/pending draft chips. Opening any pill drops a compact floating popover (`292–356px` wide) over a small corner — **0 px vertical row compression**.
- **Signature Detail Pattern (2-Column In-Sheet Sub-View):** Clicking a scenario name smoothly swaps the sheet interior to a dedicated full-height reading surface with a sticky breadcrumb bar (`← Back to search results · Page 3 · Row 104 · #4314 / #91104`, plus `← Prev` / `Next →`). On `≥1160px`, a balanced `1.35fr : 1fr` two-column grid gives execution stack traces maximum horizontal width (`max-height: 430px`) beside neatly separated Case vs Launch tags, ambiguous siblings, and ReportPortal deep-links.
- **Strengths:** Strongest visual cue that search is a temporary modal utility; widest error-log reading surface; calmest initial chrome for simple one-off queries.
- **Weaknesses:** Launch and Case tag popovers cannot both stay open side-by-side simultaneously during complex iterative filtering; stepping into the detail sub-view hides the surrounding table rows until returning via `← Back to search results` / `Esc`.

---

## 4. Comparative Matrix & Explicit Designer Recommendation

| Criterion | V2 (Failed) | Option A · Workspace Sheet ★ | Option B · Split Drawer | Option C · Modal + Popovers |
|---|---|---|---|---|
| **Filter-open table height (`1280×720`)** | `< 1` row (Fail) | **~10–11 rows (unobscured)** | ~10–11 rows *(left overlap while open)* | ~9–10 rows *(corner overlap while open)* |
| **Filter-open table height (`1440×900`)** | ~1.5 rows (Fail) | **~14–15 rows (unobscured)** | ~14–15 rows *(left overlap while open)* | ~13–14 rows *(corner overlap while open)* |
| **Simultaneous Launch + Case tag visibility** | High *(at fatal height cost)* | **High (zero height cost)** | High *(inside drawer)* | Moderate *(one popover at a time)* |
| **Default horizontal column spaciousness** | Poor (narrow modal) | Good *(Full width when rail collapsed)* | **Excellent (100% width, 8 cols)** | Very good (`96vw`, 6 cols) |
| **Multi-row consecutive triage speed** | Poor (left overlay) | Very good (`Prev/Next` + scrim) | **Excellent (live docked split)** | Good (`Prev/Next` in sub-view) |
| **Long stack-trace log readability** | N/A | Good (`480–700px` drawer) | Very good (`~59%` wide split) | **Excellent (2-col full sheet)** |
| **Consistency with `v0.5.7` UI grammar** | Low | **Highest (reuses Facets rail + Inspector drawer)** | High | High |
| **Draft-vs-applied clarity** | Subtle text note | **Highest (sticky rail footer + dashed chips)** | High (bar + drawer footer) | High (pill bar + dashed chips) |
| **Implementation complexity in React SPA** | Low | **Lowest (reuses existing `EvidenceInspector` geometry)** | Medium (responsive split/overlay switch) | Low–Medium (4 anchored popovers) |

### Designer Recommendation: **Ship Option A as the MVP Default**

We explicitly recommend **Option A (`option-a-workspace-sheet.html`)** for V3 production implementation:

1. **Directly eliminates V2's #1 failure mode without occlusion:** Unlike popovers (C) or floating drawers (B), a collapsible left rail is the *only* geometry where complex `Launch tag + Case tag` refinement and the entire vertical table of results sit **side-by-side simultaneously with zero overlap** at `1280×720`, `1440×900`, `1728×1117`, and `1920×1080`.
2. **Maximum product cohesion & lowest cognitive load:** Every user already recognises the left Facets rail (`02_failures_clearing_light_1440.png`) and right slide-over `EvidenceInspector` (`06_evidence_inspector_light_1440.png`). Option A feels 100% native to `v0.5.7` while maintaining clear visual separation via the top `Dashboard preserved` lock strip.
3. **Cleanest React reuse:** The existing `EvidenceInspector` slide-over layout drops straight into Option A with minimal CSS divergence (adding only the prominent `← Back to search results` return bar and row stepper).

**Honest Trade-Off & Optional Follow-Up:**
- If human reviewers strongly prioritise stepping through many consecutive failures side-by-side on `≥1440px` monitors, **Option B's `Split view` dock toggle** is a strong alternative (or an easy v1.1 enhancement layered right onto Option A's right inspector!).
- If stakeholders insist on seeing a dimmed rim of the Dashboard around the overlay at all times, **Option C** is immediately viable (or apply a subtle `10px` framed inset to Option A's sheet).

*Note: All visible row numbers above are target geometric calculations. Official rendered measurements across `1280×720`, `1440×900`, `1728×1117`, `1920×1080`, and `125%` browser zoom will be collected independently by the UX Verification Agent.*

---

## 5. Exact 6-Point Return Contract & Keyboard Map

### Return Restoration Invariants (Identical Across A, B, and C)
When opening `(project, launchId, itemId)` and returning via **`← Back to search results`**, **`Esc`**, or **`Alt+←`**:
- Reuses already-fetched page results (**zero redundant search requests**).
- Restores:
  1. **Committed applied filters**
  2. **Uncommitted draft edits** (if a user typed a draft change *before* opening a detail without submitting, their draft survives intact!)
  3. **Active sort & page size** (`25` / `50` / `100`, default `50`)
  4. **Exact result page** (e.g., Page `3`)
  5. **Exact table scroll offset** (`[data-testid="fte-table-scroll"].scrollTop`)
  6. **Exact keyboard focus** (`document.activeElement` restored to `[data-testid="fte-row-link-{launchId}-{itemId}"]` with `preventScroll: true` + brief `900ms` calm return highlight pulse)
- **Unavailable target handling:** `404` (deleted), `403` (restricted item), and `evidence_unavailable` render a non-destructive inline alert **inside that exact row** (`data-testid="fte-row-error-{launchId}-{itemId}"`), **never** substituting a sibling row with the same name or `testCaseId`. Other rows remain immediately clickable.
- **Project switch & `403` access revocation:** Immediately aborts in-flight requests, clears cached results, resets session/draft/applied filters, and closes any open Evidence Inspector.

### Keyboard Accessibility Map

| Shortcut | Context | Behaviour |
|---|---|---|
| `/` | Dashboard (overlay closed, outside inputs) | Focuses `#pj-global-search` for instant local filtering (`shared.q`) — unchanged from `v0.5.7` |
| `Shift+Enter` | Inside `#pj-global-search` | Opens cross-launch search seeded with current local text (does not mutate `shared.q`) |
| `Alt+Shift+F` | Anywhere | Opens cross-launch search |
| `Enter` | Inside query / launch-name input | Explicit search submission |
| `Enter` | Inside Launch/Case tag input (non-empty) | Adds tag to draft (if empty, submits search) |
| `Enter` / `Space` | Focused scenario row button | Opens exact physical execution in Evidence Inspector |
| `Alt+←` | Inside Evidence Inspector | Returns to search results & restores focus |
| `Esc` | Layered dismissal inside search | Closes **1)** tag suggestions → **2)** filter popover (Opt C) → **3)** Evidence Inspector → **4)** filter drawer (Opt B) → **5)** search overlay (restores focus to Dashboard trigger) |
| `Tab` / `Shift+Tab` | Inside `role="dialog"` | Accessible focus trap confined inside active overlay |

---

## 6. Copy & i18n Guide (`en-GB`, `zh-CN`, `zh-TW/HK`)

All 260 keys maintain 100% parity across all three locales (`en-GB` British English e.g. *Cancelled*, *Authorisation*; natural Simplified Chinese `zh-CN`; Hong Kong FinTech Traditional Chinese `zh-TW` with `html lang="zh-HK"` matching `prototype/src/i18n/intl.ts`).

| Concept | V2 Anti-Pattern (Removed) | V3 `en-GB` | V3 `zh-CN` | V3 `zh-TW` (`zh-HK`) |
|---|---|---|---|---|
| **Launch tag scope** | `LAUNCH 運行級元數據` | `Launch` | `运行` | `運行` |
| **Case tag scope** | `ITEM 用例級元數據` | `Case` | `用例` | `用例` |
| **Draft changes** | Prose note | `Unapplied changes` | `有未应用更改` | `有未套用更改` |
| **Item tag total unknown** | `後端二次校驗…P95 約 2.7 s` | `Total unknown` | `总数未知` | `總數未知` |
| **Partial launch cap** | Technical cap essay | `Partial coverage · 200/540 launches` | `部分覆盖 · 200/540 次运行` | `部分覆蓋 · 200/540 次運行` |
| **Bounded ≤18 fallback** | `Quick scope · Path D` | `Bounded · newest 18 launches` | `受限范围 · 最近 18 次运行` | `受限範圍 · 最近 18 次運行` |
| **429 busy** | `HTTP 429 … single-CPU databases` | `Search is temporarily busy.` | `搜索暂时繁忙。` | `搜尋暫時繁忙。` |
| **409 filter deleted** | Conflated w/ unconfigured | `This project’s configured launch filter was removed…` | `当前项目预置的运行筛选器已被删除…` | `此項目預設的運行篩選器已被刪除…` |
| **409 filter modified** | Raw error code | `This project’s configured launch filter was changed…` | `当前项目预置的运行筛选器已被修改…` | `此項目預設的運行篩選器已被修改…` |
| **410 expired** | — | `Results snapshot expired.` | `结果快照已过期。` | `結果快照已過期。` |
| **Return button** | `Close ×` | `← Back to search results` | `← 返回搜索结果` | `← 返回搜尋結果` |
| **Comma validation** | Raw `400` string | `Commas (,) aren’t supported in tags. Please add each tag separately.` | `标签中不支持逗号 (,)，请逐条添加。` | `標籤不支援逗號 (,)，請逐條加入。` |

**Verified Sorts Only (`DIV-01` Aligned):** Per `BACKEND_CONTRACT_V3.md §3.5`, **only `Newest first` (`startTime DESC, itemId DESC`) is enabled at MVP**. Pending sorts (`Oldest first`, `Scenario A → Z`, `Scenario Z → A`, `Status`) render as disabled `<option disabled>` items marked `(pending verification)` until both upstream SQL and cross-page merge ordering are verified on staging (`executeSearch()` rejects non-enabled sorts with `400 sort_not_enabled`). Unverified/HTTP-500 upstream sorts (`duration`, `endTime`, `issueType`) remain excluded.

---

## 7. Simulated Dataset Specification (`shared-data.js`)

> **Clear Separation Disclosure:** Every row, launch, log line, and cap label (`200 of 540`) inside `shared-data.js` is **deterministic simulated mock data** for offline UX testing — **NOT** live staging service capacity or measured benchmark evidence.

| Project | Governance Shape | Anchor Filter | Simulated Launches | Simulated Leaf Executions | Flagship Multi-Page Query | Embedded Verification Anchors |
|---|---|---|---:|---:|---|---|
| **`clearing`** | Governed · Multi-launch cycle + **Shared System Test Launch** (`#4301`) | Configured (`qi-all-default-launches`) | **28** *(incl. 1 `INTERRUPTED` `#4298`, 1 historical `#3812` >30d / rank `#438`, 1 `adhoc` `#4295`, 1 `obs:unmatched` `#4294`, 1 inherited-tag probe `#4316`)* | **324** | `Failed` + `L: cycle_id:20261205-001` + `C: component:Margin Calculation` → **138 FAILED** (`50/page` = **3 pages**: `1–50`, `51–100`, `101–138`; **142** w/ `INTERRUPTED`) | • **Page 1:** `TC-MRG-0108` dup pair (`#4301`), unbreakable long token name (row 5), mixed CJK/EN long name (row 7), 3-attempt retries (rows 1 & 9), `deleted_404` w/ sibling `TC-MRG-0115` (row 12), `adhoc` `#4295` (row 14)<br>• **Page 3:** 2-attempt retry (row 102), `TC-MRG-0244` dup pair (rows 103–104), unbreakable long token + `obs:unmatched` `#4294` (row 105), **`deleted_404` sharing `TC-MRG-0244` (row 106)**, **`forbidden_403` (row 109)**, **`evidence_unavailable` (row 112)**, empty-log failure (row 115)<br>• **Exact Case-Sensitive Pair:** `TC-SET-0412` (`14` rows, hash `1540291327`) vs `tc-set-0412` (`3` rows, same hash)<br>• **Inherited-Tag Trap:** Launch `#4316` carries launch tag `component:Margin Calculation`, items own `component:Settlement` → `0` leaked rows<br>• **Colon & Bare Tags:** `build:rel:2026.12.05-rc1`, `spec:iso20022:pacs008`, `eod-critical`, `canary-checked`, `quarantine-candidate`, `regression-core` |
| **`payments-api`** | Observed · Generic flat web/API (zero clearing terms, zero streams) | **Unconfigured** (natural **≤18 bounded fallback**) | **23** *(21 completed in 14d → caps to newest **18 of 21**, + 1 `INTERRUPTED` `#21190`, + 1 historical `#1802` 52d)* | **154** | `Failed` + explicit `Last 14 days` → **72 FAILED** in newest 18 launches (`25/page` = **3 pages**) | • Flat generic tags: `branch`, `service`, `tier`, `region`, `image:sha256:9f86d0`, bare `nightly`, `pci-scope`, `smoke`, `webhook`, `flaky-watch`, `idempotency`<br>• Case-sensitive pair: `PAY-AUTH-004` vs `pay-auth-004`<br>• Duplicate ID: `PAY-WH-019`<br>• Long unbreakable webhook URL scenario (`PAY-LONG-001`)<br>• `deleted_404` item (`#50031`) |

Simulated server coverage metadata (clearly labelled in mock banners): `partial_cap` simulates `200` covered of `540` candidate launches (anchor horizon `2,000`).

---

## 8. Stable `data-testid` Hooks for Independent Verification

- **Dashboard shell:** `pj-project-select`, `pj-global-search`, `pj-open-cross-search-btn`, `pj-search-popover`, `pj-zero-match-cta`, `pj-dashboard-rows`, `pj-density-toggle`, `pj-theme-toggle`, `pj-locale-select`
- **Mock bar (`30px`, collapsible):** `proto-harness-bar`, `proto-harness-toggle`, `proto-harness-restore`, `proto-state-select`, `proto-scenario-select`, `proto-nosuggest-toggle`, `proto-open-search`, `ctx-integrity-badge`
- **Search dialog:** `fte-dialog`, `fte-context-strip`, `fte-project-select`, `fte-mode-select`, `fte-query-input`, `fte-search-btn`, `fte-cancel-btn`, `fte-reset-btn`, `fte-discard-draft-btn`, `fte-dirty-indicator`, `fte-close-btn`, `fte-filter-toggle`, `fte-filter-panel`, `fte-status-{STATUS}`, `fte-window-select`, `fte-date-from`, `fte-date-to`, `fte-launch-name-input`, `fte-lattr-input`, `fte-lattr-add-btn`, `fte-lattr-suggestions`, `fte-iattr-input`, `fte-iattr-add-btn`, `fte-iattr-suggestions`, `fte-include-interrupted`, `fte-has-retries`, `fte-validation-error`, `fte-active-chips`, `fte-notice-banner`, `fte-optin-fallback-btn`, `fte-retry-btn`, `fte-refresh-session-btn`, `fte-summary-bar`, `fte-coverage-badge`, `fte-sort-select`
- **Option C popovers:** `fte-pill-lattr`, `fte-pill-status`, `fte-pill-window`, `fte-pill-iattr`, `fte-popover-status`, `fte-popover-window`, `fte-popover-lattr`, `fte-popover-iattr`
- **Results & pagination:** `fte-table-scroll`, `fte-results-table`, `fte-row-{launchId}-{itemId}`, `fte-row-link-{launchId}-{itemId}`, `fte-row-error-{launchId}-{itemId}`, `fte-page-size-select`, `fte-page-prev`, `fte-page-next`, `fte-page-{n}`, `fte-page-info`
- **Evidence Inspector:** `fte-inspector`, `fte-back-to-results`, `fte-inspector-title`, `fte-inspector-identity`, `fte-inspector-prev`, `fte-inspector-next`, `fte-inspector-step-error`, `fte-inspector-skip-btn`, `fte-inspector-rp-link`

---

## 9. V3.1 Post-Audit Revision Log & Measured Baseline Calibration (`2026-12-05`)

Following Independent UX Verification (`ux-verification/UX_VERIFICATION_REPORT.md`, Google Chrome `158.0.8127.108`) and Independent QA Audit (`qa/CONTRACT_COVERAGE_REVIEW.md`, `33` live assertions), **all `P0`/`P1`/`P2`/`P3` UX defects (`DEF-UX-001..012`) and High + key Medium/Low contract divergences (`DIV-01..07`, `DIV-13`, `DIV-14`) were remediated** across `prototype/`:

### Measured Baseline vs Original Target Row Counts (`clearing` Flagship, Filters OPEN, `harness=collapsed`)
In the initial Wave 2 Chrome 158 audit (before `DEF-UX-008` nowrap 2-line tag tightening), realistic multi-tag rows averaged `68.5–73.5 px` (`90–93 px` at `125%` zoom) rather than the originally estimated `44–46 px`:
- **`1280×720`:** Option A **`6 full + 1 partial`** (`0.0%` occluded) · Option B `6+1` (`27.4%` drawer occlusion) · Option C `6+1` (`11.8%` popover occlusion)
- **`1440×900`:** Option A **`9 full + 1 partial`** (`10.01` eq — **~5.9× V2's `~1.7`**, `0.0%` occluded) · Option B `9+1` (`24.3%` occluded) · Option C `8+1` (`7.7%` occluded)
- **`1728×1117`:** Option A **`12+1`** (`14+1` rail closed) · Option B `12+1` · Option C `15+1`
- **`1920×1080`:** Option A **`12+1`** (`17+1` rail closed) · Option B `15+0` · Option C `14+1`
- **`1280×720 @ 125%` (`1024×576`):** `3+1` open across A/B/C (`4+1` Option A rail closed)
- **`1440×900 @ 125%` (`1152×720`):** `5+1` open across A/B/C (`6+1` Option A rail closed)
- *V3.1 applied strict separated `flex-nowrap` Launch/Case micro-tag lines (`15.5px` height, `--row-py: 4.5px`) to eliminate 3rd/4th-line row bloat; updated post-fix measurements await independent re-run by the UX Verification Agent.*

### Summary of Remediated IDs
- **`DEF-UX-001` (`P0`):** Renamed Option C Launch pill to `data-testid="fte-pill-lattr"`, ordered `data-toggle-popover` ahead of `fte-filter-toggle`, and preserved `?popover=*` (and `?filters=open`) across initial boot `runSearch()`.
- **`DEF-UX-002` (`P1`):** Added `suppressSuggestFocusOnce` guard around post-`addTag()` input refocus and cleared `openSuggestScope = null` on `runSearch()`, `discardDraft()`, `resetAll()`, `openDetail()`, `closeSearch()`, `switchProject()`, and `revokeAccessNow()`.
- **`DEF-UX-003` (`P1`):** Fixed `Tab` / `Shift+Tab` dialog trap to capture focus when `!dlg.contains(document.activeElement)` and applied `inert` on `.pj-root` while overlay is open.
- **`DEF-UX-004` (`P1`):** Auto-closed Option B's floating left filter drawer (`filtersOpen = false`) upon search submission.
- **`DEF-UX-005` (`P1`):** Moved `V3 bar` restore pill inline inside `.fte-ctx-strip` (A/B) and `.optc-head-right` (C) when search is open, and bottom-left when collapsed on Dashboard (`0%` overlap with `Next →`).
- **`DEF-UX-006` (`P2`):** Gated all entrance animations behind one-shot `.is-entering` classes cleared right after DOM commit (eliminated ghosting flicker during typing/clicks).
- **`DEF-UX-007` (`P2`):** Added inline unavailable notice banner (`fte-inspector-step-error`) + cursor-advancing skip action inside Evidence Inspector when `↑ Prev` / `↓ Next` hits a `404`/`403`/`evidence_unavailable` row (zero sibling substitution).
- **`DEF-UX-008` (`P2`):** Separated row Launch (`L`) and Case (`C`) micro-tags onto two strict `flex-nowrap` lines + pinned `Open in RP ↗` inside a sticky inspector footer in Options A & B.
- **`DEF-UX-009` (`P2`):** Switched `Status`, `Executed`, and `RP` (`46–52px`) to clean fixed pixel column widths with `auto` Scenario column (and fixed Option B's `101.5%` column sum) to remove `1–9 px` internal table overflow.
- **`DEF-UX-010` (`P2`):** Lowered Option C header hide breakpoint from `1160px` to `860px` so context pill, Density, and Locale remain visible at `1440×900 @ 125%` (`1152px`).
- **`DEF-UX-011` (`P2`):** Option B Split View now calls `scrollIntoView({ block: 'nearest' })` on the active row without mutating full-table `savedScrollTop`, uses a compact single-line split pagination footer, widens the inline window dropdown (`min-width: 174px`), and folds `Duration` beneath `Executed` `<1380px`.
- **`DEF-UX-012` (`P3`):** Removed literal backticks and tightened Hub cards above the fold at `1440×900`; updated Hub row claims to measured baseline; replaced clearing-specific `sys-test-irs` placeholder with `nightly-e2e or checkout-api`; fixed singular/plural grammar; set `html[lang="en-GB"]`; persisted `returnFocusSelector` string; darkened Light `--ink-3` (`#506276`) for extra WCAG AA margin; added inline `data:,` favicon on all 4 HTML files.
- **`DIV-01..07`, `DIV-13`, `DIV-14`:** Disabled gated sorts (`startTime_desc` only + `400 sort_not_enabled`); canonical 5-state `totalAccuracy`/`totalKind` with `upper_bound` + `upperBoundTotalElements` on Page 1–2 for both `iattr` AND multi-page `testCaseId` + `partial_coverage` on `partial_cap`; rejected `includeInterrupted=true` alone & all-4-statuses alone in `validateQuery()`; keyed `dupTcidMap` strictly by `${launchId}::${testCaseId}`; excluded `IN_PROGRESS` launches explicitly; added `24h` window preset; enforced strict `90 × 86,400,000 ms` custom date cap (`2000-01-01` .. `now + 24h`); `pageSize`/`sort` reset `isPaging: false`; clean seeded query on `#pj-global-search` hand-off (`DIV-14`).

*Note on remaining open PO/Stage-2 items from QA (`DIV-09`, `DIV-10`, `DIV-11`, `DIV-12`, `DIV-17`): full-launch `ambiguousSiblings` card disclosure (`mode=search_preview` skips full-launch scan in Stage 2 BFF), strict BFF ABNF parsing, 5 additional edge banners, canonical wire error code strings, and synthetic parent/child mock timestamps remain documented for the Human Acceptance Pack & Stage 2 implementation.*

