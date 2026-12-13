# Integration Feasibility & Navigation Handoff Analysis

> **Status:** Phase 1 Complete (Source-Verified against `v0.5.7` commit `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`)  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Companion Docs:** `EXISTING_ARCHITECTURE_REVIEW.md`, `API_FEASIBILITY_REPORT.md`, `SAVED_FILTER_STRATEGY.md`

---

## 1. Search Entry-Point Integration (`ProjectChrome.tsx` / `shared.q` Isolation)

Per the **Task Amendment**, `ProjectChrome.tsx` (`L466-478`) already exposes `#pj-global-search` wired to `shared.q` with instant `/` keyboard activation. All three UX integration options are technically feasible **only if strict state-machine isolation is maintained**:

| Integration Pattern | Technical Feasibility | Isolation Mechanism | Engineering Notes |
|---|---|---|---|
| **Pattern 1:** Extend `pj-global-search` with an explicit scope selector (`This view` vs `Across launches`) | **Feasible** | When scope = `This view`, `<input>` binds to `shared.q` (`onSearchChange`). When scope = `Across launches`, `<input>` binds to an **independent** draft string (`fteDraftQ`), submits explicitly (Enter / Search button), and opens the overlay/drawer. | **Risk:** Switching modes inside one text box requires ensuring typing in `Across launches` never fires `setShared()` and never triggers the `"Applied here: Search: ..."` chip (`ProjectChrome.tsx:197-204`). |
| **Pattern 2:** Keep `pj-global-search` purely local + add progressive `"Search across launches…"` action triggered from the input / popover / empty state | **Feasible (Lowest Risk)** | `#pj-global-search` stays 100% bound to `shared.q` with zero behavioral change. Clicking `"Search across launches"` (or `Shift+Enter` / dropdown footer item) opens the Find Test Executions modal/drawer **pre-seeded** with a one-way snapshot copy of `shared.q` (without clearing or modifying `shared.q`). | Preserves single visible search entry point in the context bar, eliminates mode-confusion risk, and leaves instant `/` filtering + URL `?q=` completely untouched. Also works cleanly when `shared.q` is empty (focus dropdown offers `"Find executions across launches…"`). |
| **Pattern 3:** Separate permanent button/input alongside `pj-global-search` | **Feasible (Higher Chrome Density)** | Completely separate component/trigger button (`Find executions`) + independent `<dialog>` drawer. | Only recommended if Agent A's UX evaluation shows Pattern 1 and Pattern 2 create unacceptable ambiguity (per Task Amendment rule against redundant permanent search controls). |

### Mandatory State Isolation Contract (Applies to ALL 3 Patterns)

```text
Existing ProjectApp state (UNTOUCHED while Find Test Executions is open):
  ├── shared: { attrs, q }            <-- synced to hash ?q=...&f=...
  ├── scopeId, windowOpt, groupBy     <-- synced to hash ?scope=...&win=...&group=...
  ├── anchorLaunchId, brushRange      <-- synced to hash ?anchor=...
  ├── mode ('overview'|'failures'|'compare'|'stability')
  ├── failuresLocal, compareState
  └── abortControllers: l1, l2, cmp, ev, hm, st

Independent Cross-Launch Search state (useCrossLaunchSearch hook / isolated state slice):
  ├── open: boolean
  ├── draft: CrossLaunchQueryDraft    (never reads/writes URL ?q= or ?f=)
  ├── submitted: CrossLaunchQuery | null
  ├── page: number, pageSize: number, sort: string
  ├── status: 'idle' | 'loading' | 'success' | 'error' | 'aborted'
  ├── requestSeq: number              (monotonic token rejecting stale out-of-order responses)
  ├── searchAbortRef: AbortController (registered in ProjectApp.abortAllRequests())
  ├── response: CrossLaunchSearchDto | null
  ├── error: NormalizedSearchError | null
  └── prevFocusRef: HTMLElement | null (restored on Escape/Close when closing without navigating)
```

**Verified invariants:**
- Opening, editing filters, submitting, paginating, canceling, or encountering errors in cross-launch search executes **zero** setters on `shared`, `scopeId`, `windowOpt`, `groupBy`, `anchorLaunchId`, `brushRange`, `failuresLocal`, `compareState`, or `mode`.
- Closing the overlay without choosing a navigation action (`Escape`, close button, backdrop click) aborts any in-flight `searchAbortRef`, discards/pauses transient error state, keeps the exact prior DOM & diagnostic context untouched, and restores focus to `prevFocusRef` (same native `<dialog>` pattern as `EvidenceInspector.tsx:99-131`).
- `/` global shortcut in `ProjectApp.tsx:418` adds `&& !searchOpen` so typing `/` inside the search drawer does not steal focus back to `#pj-global-search`.
- `switchProjectSafely()` (`ProjectApp.tsx:243-295`), `handleFatalAuthOrForbidden()` (`L216-239`), and `subscribeRpParentProject()` (`rpEntry.ts:70-99`) immediately call `searchAbortRef.current?.abort()` and clear `response` + `error` + close overlay (preventing cross-project stale display inside RP's reused iframe).

---

## 2. Exact Navigation Feasibility Matrix (Execution Type → Destination)

When a user selects a physical execution `(project, launchId, itemId)` from cross-launch search results, **not every launch/item can enter a governed Project Dashboard workspace directly**. Below is the exact source-verified matrix against `v0.5.7`:

| Execution / Launch Category | Returned by RP Path B (`/item?filterId`)? | Present in `overview.launches` (newest 400)? | `qualified` in `analytics.ts`? | Can set as `anchorRun` today (`ProjectApp.tsx:567-573`)? | Can open `EvidenceInspector` directly (`getItemEvidence`)? | Can open in Native RP (`testItemUrl`)? | Recommended Navigation Target & Required Changes |
|---|---|---|---|---|---|---|---|
| **1. Governed stream launch — `FAILED` item** (within newest 400) | **Yes** | **Yes** | `true` | **Yes** (if `scopeId` is first switched to `stream:<id>`) | **Yes** | **Yes** (`#/{p}/launches/all/{lid}/{...path}/{iid}/log`) | **Primary:** Switch `scopeId` -> `stream:<id>`, set `anchorLaunchId = launchId`, `mode = 'failures'` (`failScope = 'failed'`), and open `EvidenceInspector` for `(launchId, itemId)`. |
| **2. Governed stream launch — `PASSED` or `SKIPPED` item** (within newest 400) | **Yes** | **Yes** | `true` | **Yes** (after switching `scopeId`) | **Yes** | **Yes** | **Primary:** Open `EvidenceInspector` directly (`kind: 'case'`, leaving active workspace unchanged **or** optional "Open launch in Failures (All)" setting `failScope = 'all'`). **Caveat:** Current default `failScope = 'failed'` (`state.ts:112`) hides `PASSED`/`SKIPPED` rows! |
| **3. Observed project launch — qualified** (`nick_personal`, `qi-ui-stress-validation`, `qi-fte-poc`, newest 400) | **Yes** | **Yes** | `true` | **Yes** (after switching `scopeId` to matching `obs:...` scope) | **Yes** | **Yes** | Same as #1/#2 using the launch's `obs:*` scope. Preserve heterogeneous `obs:all` baseline guard (`reconcile.ts:135-147`). |
| **4. Historical qualified launch OLDER than newest 400** (`scanIncomplete: true`) | **Yes** (if within `launchesLimit`) | **No** (outside `4 × 100` cap at `service.ts:81, 263`) | `true` (via `ensureLaunchSummary`) | **NO** — `scopeCohort.qualifiedAsc` only contains the newest 400; `ProjectApp.tsx:569` **silently falls back to `currentRun`!** | **Yes** (`ensureLaunchSummary` at `service.ts:380` calls `GET /launch/{id}`) | **Yes** | **Primary (Zero semantic change):** Open `EvidenceInspector` directly (or Native RP deep link) with explicit label `"Outside 400-launch dashboard window"`. Do **not** silently land user on `currentRun`! |
| **5. `INTERRUPTED` / `STOPPED` / `CANCELLED` launch** (DEFAULT mode) | **Yes** (`DefaultLaunchFilterProvider` only excludes `IN_PROGRESS`) | Yes (if newest 400) | `false` (`diagnosticKind: 'interrupted'`, `analytics.ts:294-297`) | **NO** — excluded from `qualifiedAsc` | **Yes** (`ensureLaunchSummary` loads it, `getItemEvidence` locates item!) | **Yes** | **Primary:** Open `EvidenceInspector` directly (with explicit diagnostic/incomplete badge) **and** offer Native RP deep link + optional diagnostic Compare link (`CompareWorkspace` accepts non-qualified launches with official delta withheld). Never promote into `qualifiedAsc`! |
| **6. Non-governed / Excluded `DEFAULT` launch** (`adhoc`, `rerun`, or `obs:unmatched` in configured project) | **Yes** | Yes (if newest 400) | `false` (`diagnosticKind: 'adhoc' \| 'excluded'`, `analytics.ts:285-323`) | **NO** — `obs:unmatched` has `qualifiedCount: 0` (`L470`) | **Yes** (via `ensureLaunchSummary`) | **Yes** | **Primary:** Direct Native RP deep link (`testItemUrl`) **plus** optional quick `EvidenceInspector` preview with explicit `"Excluded from governed diagnostics"` notice. Never force into governed stream KPIs! |
| **7. `IN_PROGRESS` (running) launch** | **NO** — hardcoded `status != IN_PROGRESS` in `DefaultLaunchFilterProvider.java:64-68`! | Yes (up to 10 in `overview.runningLaunches`) | `false` | **NO** | Only via bounded single-launch query (Path D) | **Yes** | Not returned by Path B/C cross-launch search! UI **must disclose** that running (`IN_PROGRESS`) launches are excluded from cross-launch index (only single-launch inspection / Native RP covers live runs). |
| **8. `DEBUG` mode launch** | **NO** — hardcoded `mode = DEFAULT` in `DefaultLaunchFilterProvider.java:69-70`! *(Note: Path A `/item/search` DOES include `DEBUG`!)* | Yes (up to 30 via `/launch/mode`) | `false` (`diagnosticKind: 'debug'`) | **NO** | Only if reached via Path A or Path D | **Broken in `rpLinks.ts`!** Needs `#/{p}/userdebug/all/{lid}/{...path}/{iid}/log` | Excluded from Path B/C by upstream RP design; disclose `"DEFAULT launches only (DEBUG excluded)"`. Fix `rpLinks.ts` to take `mode` before deep-linking any `DEBUG` launch. |
| **9. Deleted launch (race between search & click)** | Was present when searched | No | N/A | N/A | **HTTP 404** (`ensureLaunchSummary` -> `getLaunch` 404) | Native RP 404 / Not Found | Surface clean inline toast/error `"Launch #X is no longer available in ReportPortal"` and keep search results visible so user can re-run or pick another execution. |

---

## 3. Specific Frontend & BFF Integration Risks / Needed Minimal Changes (For Future Implementation)

1. **Direct `EvidenceInspector` loading cost (`bff/src/project/service.ts:879-925`):**
   - Today, `getItemEvidence(project, itemId, launchId)` downloads **every statistical leaf** of `launchId` (`fetchLaunchLeaves`) to find `itemId` and compute `ambiguousLaunchRecords`.
   - On small launches (18–80 items), that is 1 upstream request (~25–50 ms). On 2,000-case launches (`qi-ui-stress-validation`), that is **7 sequential requests** (~300–1,000 ms) plus baseline launch leaves + optional up-to-20-run cohort verification (`L981-1004`).
   - **Mitigation (no semantic change):** Existing `getItem()` (`rpClient.ts:406-410`) + `listItemLogs()` (`L484-508`) can already serve fast 2-call evidence previews for non-governed/historical items where full-launch baseline comparison is ineligible, OR reuse existing `getItemEvidence()` with clear loading state and `AbortSignal` when navigating into a governed launch.
2. **Exact `pathItemIds` for Native RP deep links:**
   - Verified in live `pathB_04_filterId_limit10.json`: Path B (`/item?filterId=...`) **already populates** `pathNames.launchPathName` (`{ name, number }`) and `pathNames.itemPaths` (`[{ id, name }]`) on every returned `TestItemResource`!
   - Thus `testItemUrl()` can be constructed **immediately on every search result row with zero extra API calls** (zero N+1!).
3. **Optional URL deep-link parameter (`?inspect={launchId}:{itemId}`):**
   - Currently absent from `ProjectApp.tsx` and `state.ts:382-405`.
   - Adding an optional `inspect` hash parameter is straightforward and enables shareable links directly to a physical execution inside `EvidenceInspector`, provided `ProjectApp.tsx:298-358` parses it cleanly and clears stale state if `404` or `403`.
4. **Preventing silent `anchorRun` fallback (`ProjectApp.tsx:567-573`):**
   - When navigating from search to a launch inside the dashboard, **only** classify `navigation.kind = 'project-dashboard'` when the BFF confirms the launch is in the newest-400 window **and** `qualified === true`.
   - Otherwise return `navigation.kind = 'inspector-or-native'` (for non-qualified / >400th `DEFAULT` launches) or `navigation.kind = 'native-only'` (with explicit `reason`, e.g., `'excluded_by_stream_policy'`, `'outside_overview_window'`, `'interrupted'`, `'unmatched_stream'`, `'debug_mode'`).
5. **Cross-scope navigation transparency:**
   - If the selected execution belongs to a *different* scope (e.g. user is viewing `stream:ccd-sit` and clicks an execution in `stream:eod-preprod`), switching `scopeId` resets `analysis`, `historyMatrix`, and `stabilityDto` (`ProjectApp.tsx:996-1007`). The UI should either:
     - Open `EvidenceInspector` **in-place** as a zero-disruption primary preview (keeping current scope intact), AND offer an explicit button `"Jump to launch #4235 (switches scope to EOD · preprod)"`, **or** clearly label the scope switch before committing it.
6. **Zero mutation of `shared.q` on navigation:**
   - Jumping to `Failures` for `(launchId, itemId)` should highlight/open the exact physical `itemId` (`EvidenceInspector` / scroll-to-row) rather than silently overwriting `shared.q` with the scenario name (which would hide sibling failures and mutate `?q=` in the user's URL). If the user explicitly clicks `"Filter this launch by name"`, that is a deliberate local-filter action.
7. **Native RP `DEBUG` deep-link builder (`prototype/src/data/rpLinks.ts:13-32`):**
   - Add an optional `mode: 'DEFAULT' | 'DEBUG' = 'DEFAULT'` parameter mapping `DEBUG -> userdebug/all` (must be verified once against live `service-ui:5.15.6` if `DEBUG` links are ever surfaced).
8. **CSP & Same-Origin Iframe safety (`bff/src/server.ts:61-62`):**
   - `connect-src 'self'` already permits same-origin calls to `/portfolio/api/projects/:project/executions/search` (proposed future route). No external origins, WebSockets, or relaxed CSP directives are required.
