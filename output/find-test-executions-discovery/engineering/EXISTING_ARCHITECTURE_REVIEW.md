# Existing Architecture & Search Integration Audit

> **Status:** Phase 1 Complete (Source-Verified against `v0.5.7` commit `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`)  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Scope:** BFF architecture (`bff/src/**`), Frontend Project Quality Intelligence architecture (`prototype/src/project/**`), routing (`prototype/src/state/route.ts`), deep-link builders (`prototype/src/data/rpLinks.ts`), and **Task Amendment** (`pj-global-search` / `shared.q` propagation).  
> **Constraint:** Read-only audit; zero production source files modified.

---

## 1. Executive Summary

The deployed **Quality Intelligence Dashboard (`v0.5.7`, branch `v1.1-product-craft`, commit `bfdc56b`)** is a strictly **GET-only, stateless Node.js BFF + React SPA** served under `/portfolio/` alongside ReportPortal `26.0.7` (`service-api:5.15.6`).

Key architectural facts that govern *Find Test Executions*:

1. **Strict GET-only transport boundary:** Both `bff/src/server.ts` (`L182-186`) and `bff/src/rpClient.ts` (`L202-207`) allow only `GET`/`HEAD` requests. Any design requiring `POST`/`PUT`/`DELETE` against ReportPortal's `/api/v1/{project}/filter` endpoint crosses a foundational security/operational boundary in the BFF.
2. **Fail-closed viewer authorization on every request:** `authorizeProjectViewer()` (`bff/src/auth.ts:80-123`) re-calls `GET /api/users` on every request, checks explicit membership in `assignedProjects` even for `ADMINISTRATOR` users when `adminSeeAll` is false (default), and isolates all in-memory caches by a 24-hex SHA-256 `authScopeKey` derived from `{ login, project, assigned }` (never raw tokens).
3. **Existing contextual search (`pj-global-search`) is 100% client-side, instant, and synchronous:** Mounted inside the persistent `ProjectChrome.tsx` context ribbon (`L466-478`), bound to `shared.q` (`ProjectApp.tsx:130, 1017`), triggered by `/`, synchronized to hash query param `?q=...`, and evaluated via `matchesSharedFilters()` (`prototype/src/project/state.ts:190-217`) across **in-memory** rows already loaded for the active workspace — **never across arbitrary project launches**.
4. **Statistical leaf contract & physical identity are enforced uniformly:** `isStatisticalLeafItem()` (`bff/src/project/leafSelector.ts:244-252`) strictly requires `hasStats === true && hasChildren === false && statistics.executions.total === 1`. Compare reconciliation (`bff/src/project/reconcile.ts`) keeps duplicate `testCaseId`s separated and protects against 32-bit `testCaseHash` collisions.
5. **Major deep-link / navigation constraints exist today:** `anchorRun` (`ProjectApp.tsx:567-573`) only resolves launches present in `scopeCohort.qualifiedAsc` (newest 400 `DEFAULT` launches, `qualified === true`). There is no URL parameter to deep-link directly to an exact `itemId` in `EvidenceInspector`, `Failures` defaults to `failScope: 'failed'` (hiding `PASSED`/`SKIPPED` executions), and `rpLinks.ts` constructs `/launches/all/...` for all launches without a `/userdebug/all/...` branch for `DEBUG` launches.

---

## 2. Backend (BFF) Architecture Inventory

### 2.1 ReportPortal API Client — `bff/src/rpClient.ts`

| Component / Invariant | Exact Lines | Verified Behavior |
|---|---|---|
| Security header & fixed-origin contract | `L1-15`, `L116-137`, `L160-171` | Validates `http`/`https` origin at startup; `SAFE_PROJECT_RE = /^[a-zA-Z0-9_.-]+$/`; base path defaults to `/api`; default per-request timeout `8_000 ms`. |
| Forbidden item sort guard | `L117`, `L377-379` | `FORBIDDEN_ITEM_SORT_RE = /\b(duration\|endTime\|issueType)\b/i` rejects sorts that trigger HTTP 500 PostgreSQL `GROUP BY` errors in RP `5.15.6`. |
| `getJson<T>()` transport | `L173-239` | Hardcodes `method: 'GET'` and `redirect: 'manual'` (`L203-205`). Rejects HTTP `3xx` (`redirect_rejected`, `502`) so Bearer tokens are never redirected. Propagates external `AbortSignal` (`L180-182, 194-195, 209-211`) mapped to `code: 'aborted'`, status `499`. Never proxies raw upstream error bodies (`L224-232`). |
| `getInfo()` / `getCurrentUser()` / `getProject()` | `L241-267` | Public `/info`, authenticated `/users`, and `/v1/project/{project}` (for dynamic custom defect subtypes). |
| `listLaunches()` | `L273-311` | `GET /v1/{project}/launch` (never `/launch/latest`). Supports `filter.has.compositeAttribute` (comma-joined AND), `filter.eq.status`, `page.sort`, `page.page`, `page.size` (bounded `1..300`). |
| `listDebugLaunches()` | `L317-344` | `GET /v1/{project}/launch/mode?filter.eq.mode=DEBUG` (`page.size` bounded `1..100`). **Bonus pre-existing defect observed live (2026-12-05):** RP `5.15.6` rejects `filter.eq.mode=DEBUG` on `/launch/mode` with HTTP `400` (`errorCode 40011`: *"Filters for 'mode' aren't applicable for project's launches"*), whereas `/launch/mode` without that param returns HTTP `200`. Currently swallowed by `service.ts:300-303`. (Production code left untouched per contract.) |
| `getLaunch()` | `L347-351` | `GET /v1/{project}/launch/{launchId}` (positive int validation). |
| `listItems()` | `L360-403` | `GET /v1/{project}/item` — currently **requires single `launchId`** (`filter.eq.launchId`, `L382`). Supports `hasStats`, `hasChildren`, `hasRetries`, `status`, `sort`, `page`, `size` (`<= 300`). Does **not** expose `filterId`, `launchesLimit`, `isLatest`, `filter.in.launchId`, `filter.cnt.name`, `filter.eq.testCaseId`, or `/item/search`. |
| `getItem()` | `L406-410` | `GET /v1/{project}/item/{itemId}` (single item detail; currently unused by `getItemEvidence`). |
| `listItemAttributeKeys()` | `L416-430` | `GET /v1/{project}/item/attribute/keys?launch={id}&filter.cnt.attributeKey=` (always binds a single `launch`, even though upstream makes `launch` optional). |
| `getItemHistory()` | `L436-481` | `GET /v1/{project}/item/history`, caps `historyDepth` `1..30` and `page.size` `1..100`. |
| `listItemLogs()` | `L484-508` | `GET /v1/{project}/log?filter.eq.item={itemId}&page.size={<=50}&page.sort=logTime,DESC`. |
| `listLaunchClusters()` | `L511-530` | `GET /v1/{project}/launch/cluster/{launchId}`. |

**Reusability:** `ReportPortalClient.getJson`, timeout/abort propagation, `SAFE_PROJECT_RE`, `FORBIDDEN_ITEM_SORT_RE`, `parsePageMeta()`, and `RpUpstreamError` are directly reusable. Adding Saved Filter mutations (if Strategy B were chosen) would require widening the client beyond GET-only.

### 2.2 HTTP Server & Route Contract — `bff/src/server.ts`

- **Method gate (`L182-186`):** Rejects anything other than `GET` and `HEAD` with HTTP `405 Method Not Allowed` (`Allow: GET, HEAD`).
- **Security headers (`L51-63`):** JSON routes emit `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, `Cache-Control: private, no-store`, `Vary: Authorization`. HTML shell emits `X-Frame-Options: SAMEORIGIN` and strict CSP (`frame-ancestors 'self'`, `connect-src 'self'`).
- **Active Project API routes (`L248-416`):**
  1. `GET /portfolio/api/projects/:project/overview` (`L274-282`) — L1 launch overview
  2. `GET /portfolio/api/projects/:project/launches/:id/analysis` (`L285-305`) — L2 single launch analysis
  3. `GET /portfolio/api/projects/:project/compare?base=&cand=` (`L308-328`) — L2 pair comparison
  4. `GET /portfolio/api/projects/:project/items/:id/evidence?launchId=&baselineId=` (`L331-356`) — L2 on-demand Evidence Inspector
  5. `GET /portfolio/api/projects/:project/history-matrix?launchIds=&groupBy=` (`L359-381`) — L3 component heatmap
  6. `GET /portfolio/api/projects/:project/stability?launchIds=&anchorId=` (`L384-406`) — L3 stability & timing
- **Client disconnect propagation (`L266-270, L412-414`):** Attaches `res.on('close', onClose)` to abort a per-request `AbortController` if the HTTP response closes before `res.writableEnded`. Aborted upstream calls end silently with log status `499` (`L110-114`).
- **Error mapping (`L104-157`):** Maps `unauthorized -> 401`, `forbidden -> 403`, `400/404 -> 400/404`, `timeout -> 504`, other upstream errors -> `502`, unexpected errors -> `500` — all without leaking upstream stack traces or tokens.

### 2.3 Authentication & Authorization — `bff/src/auth.ts`

- `extractBearerToken()` (`L39-43`): parses `Authorization: Bearer <token>`.
- `authorizeViewer()` (`L45-74`): portfolio-level gate (`assignedProjects ∩ configuredProjects`).
- `authorizeProjectViewer()` (`L80-123`):
  - Validates project slug regex (`/^[a-zA-Z0-9_.-]+$/`, `L87-89`).
  - Re-validates session on **every request** via `GET /api/users` (`L90`) — never caches raw Bearer tokens.
  - Checks `permitted = assigned.has(project) || (isAdmin && Boolean(opts.adminSeeAll))` (`L94`). Fails closed with `403` otherwise (`L96-98`).
  - **Live-verified on `rp-2607` (2026-12-05):** Even after `nick` was promoted to `userRole: ADMINISTRATOR`, `GET /portfolio/api/projects/superadmin_personal/overview` returned **HTTP `403`** because `adminSeeAll` defaults to `false`, whereas direct RP `GET /api/v1/superadmin_personal/launch` returned HTTP `200`.
  - **Gap to note for *Find Test Executions*:** `AuthorizedProjectContext` (`L27-37`) does **not** currently expose the viewer's per-project `projectRole` (`OPERATOR`, `CUSTOMER`, `MEMBER`, `PROJECT_MANAGER`) from `user.assignedProjects[project].projectRole` (`rpClient.ts:50`), nor `user.userRole`. Because RP `5.15.6` blocks `OPERATOR` from `filterId`-based item queries (`GetTestItemHandlerImpl.java:214-220`), any future search endpoint should retain `projectRole` on `AuthorizedProjectContext` to surface clear capability/role handling without redundant calls.
  - `authScopeKey` (`L107-110`): `sha256(JSON.stringify({ login, project, assigned })).slice(0, 24)` isolates cache keys cleanly across users and permission sets.

### 2.4 Configuration, Normalization & Scanner

- **`bff/src/config.ts` (`L1-148`):** Loads YAML/JSON `PortfolioConfig` (`department`, `streams[]`). Enforces `pf.stream` + `pf.env` in `match` (`L106-108`), positive `allowedRunTypes` allowlist (`L110-112`), default `excludeRunTypes: ['debug', 'adhoc', 'rerun']` (`L30`), default `scopeKey: 'pf.scope'`, `scopeTolerance: 0.1`.
- **`bff/src/normalizer.ts` (`L1-137`):** `normalizeLaunch()` (`L72-126`) handles omitted zero counters, empty `statistics: {}`, `endTime: null` on `IN_PROGRESS` (rejects completed launches without `endTime` at `L85`), epoch-ms or ISO timestamps, and restricts status to `KNOWN_STATUSES` (`L16`) and mode to `DEFAULT | DEBUG` (`L88`). Note: `normalizeLaunch()` rejects unknown statuses rather than coercing to `PASSED`.
- **`bff/src/scanner.ts` (`L1-176`):** Used by Portfolio overview (`bff/src/service.ts:114`). Separates `IN_PROGRESS` query from completed launch scans, bounds pages (`pageSize=50`, `maxPages=10`, `maxScanMs=12_000`), and exposes `scanIncomplete` when bounds stop scanning before proving latest and baseline.

### 2.5 Statistical Leaf Selection & Reconciliation — `bff/src/project/leafSelector.ts`

- **Strict leaf predicate (`L244-252`):**
  ```ts
  raw.hasStats === true && raw.hasChildren === false && Number(exec.total ?? 0) === 1
  ```
  Explicitly preserves statistical `type: 'TEST'` leaves while excluding empty `SUITE` nodes (`hasStats: true, hasChildren: false, total: 0`) and non-statistical nested steps/hooks (`hasStats: false`).
- **Internal attribute stripping (`L25`, `L163`):** Drops keys starting with `pf.seed_` or `seed_` from item attributes. **Note:** `parseItemAttributes()` (`L154-169`) also skips tag-only attributes with empty/missing `key` (`L161-162`). If cross-launch search exposes tag-only attributes, that distinction must be explicit.
- **Retry overlay (`L188-208`, `L490-534`):** Sorts embedded `retries[]` chronologically and performs a secondary `filter.eq.hasRetries=true` pass when `launch.hasRetries` is true without N+1 per-item calls.
- **Sequential single-launch paging (`L429-488`):** Fetches `page.size = 300`, `maxPages = 50` sequentially (`c = 1`), sorts by `startTime,ASC`, deduplicates by `itemId`, tracks `duplicateIdsDropped`, and sets `paginationComplete = false` on truncated empty pages (`L474-482`).
- **Native reconciliation (`L345-416`):** Reconciles leaf status counts against `launch.statistics.executions` and explicitly accounts for RP `5.15.6` folding `INTERRUPTED` leaves into `launch.statistics.executions.failed` (`L379-388`).
- **Pre-filter cardinality (`L322-337`):** `annotateLaunchCardinality()` counts exact `testCaseId` duplicates over ALL launch leaves before any UI attribute filtering.

### 2.6 Orchestration, Caching & Analytics — `bff/src/project/service.ts`, `analytics.ts`, `reconcile.ts`

- **Bounded in-memory viewer+project caches (`service.ts:102-165`):**
  - `leafCache`, `historyCache`, `subtypeCache` — default `cacheTtlMs = 30_000` (30s), `maxCacheEntries = 120` (FIFO eviction via `Map.keys().next()`), bypassed via `?refresh=1`.
  - **Never caches partial/unreconciled data** (`service.ts:325-327`, `L801-803`).
  - Evicts entries on `403` (`service.ts:120-145, 193-195, 218-220, 330-332`). Notice minor caveat in `evictAllForViewerProject()` (`L133-145`): `login` is unused (`void login`), so it evicts all cached entries for `:project:` across all viewers on a `403` (safe fail-closed, slight extra cache churn under multi-user 403s).
- **Overview launch scan bound (`service.ts:81, 227-306`):**
  - Fetches up to `10` `IN_PROGRESS` launches (`L245-250`), up to **`400` `DEFAULT` launches** (`4 × 100` sequential pages sorted `endTime,DESC`, `L263-286`), and up to `30` `DEBUG` launches (`L291-299`). Sets `scanIncomplete = true` if `totalPages > 4`.
  - `ensureLaunchSummary()` (`L367-401`) falls back to `GET /v1/{project}/launch/{launchId}` for launches older than the newest 400 when called by `getLaunchAnalysis()`, `compareLaunches()`, or `getItemEvidence()`.
- **SCALE-01 paginated `/item/history` (`service.ts:61-66, 82-84, 574-822`):** `historyPageSize=100`, `historyMaxPages=30`, `historyConcurrency=2`, strict post-filtering by exact `testCaseId` and eligible cohort launch IDs, with explicit partial-history warnings.
- **`getItemEvidence()` (`service.ts:879-1025`):** Loads full launch leaves (`L890`) even to inspect a single `itemId`, finds `ambiguousLaunchRecords` sharing `testCaseId`, optionally loads baseline leaves (`L920-924`), fetches up to 20 latest logs (`L930`), and fetches bounded cohort history (upgrading to exact leaf scan across up to 20 runs when hash collision / ambiguity / row cap occurs at `L981-1004`).
- **Stream & Scope classification (`analytics.ts:155-592`):**
  - **Configured (governed) projects** (`clearing`, `risk`, `trading`): Matches launches via shared `matchesStream()` / `exclusionReason()` / `evaluateStream()` (`prototype/src/domain/rules.ts`). Unmatched launches go to `scopeId: 'obs:unmatched'` with `qualified: false` (`L310-323`). `DEBUG`, excluded `runType`, `INTERRUPTED`/`STOPPED`/`CANCELLED`, `IN_PROGRESS`, and `total === 0` launches all get `qualified: false`.
  - **Unconfigured (observed-only) projects** (`nick_personal`, `qi-ui-stress-validation`, `qi-fte-poc`): Derives `obs:<env>|<runType>|<declaredScope>` or heterogeneous `obs:all`, plus up to 12 exact `name:<launchName>` fallback scopes (`L504-541`).
- **Dynamic attribute discovery (`analytics.ts:598-680`):** Strictly inspects `item.attributes` (explicitly noting at `L596` that RP's `/item?filter.has.compositeAttribute` inherits launch attributes!) and always appends `Suite` (`__SUITE__`) fallback.
- **Exact identity reconciliation (`reconcile.ts:251-597`):** Keeps 32-bit `testCaseHash` collisions separated (`L265-300`), preserves all duplicate `testCaseId` records in `ambiguous` groups with deltas withheld (`L328-353`), isolates missing-ID items (`L469-569`), and never merges distinct executions.

---

## 3. Task Amendment Audit — Existing Search Component (`pj-global-search`) & Context State

### 3.1 Component & DOM Details — `prototype/src/project/components/ProjectChrome.tsx`

- **Location:** Persistent Context Ribbon (`<section className="pj-context-bar">`, `L406-674`), right-aligned inside `.pj-ctx-tools` (`L465-478`) alongside the View Settings popover (`L480-632`).
- **Exact markup (`L466-478`):**
  ```tsx
  <label className="pj-ctx-search">
    <Icon name="search" size={12} />
    <input
      ref={searchInputRef}
      id="pj-global-search"
      type="search"
      placeholder={t('pj.ctx.searchPlaceholder')}
      aria-label={t('pj.ctx.searchAria')}
      value={shared.q}
      onChange={(e) => onSearchChange(e.target.value)}
    />
    {!shared.q && <kbd aria-hidden="true">/</kbd>}
  </label>
  ```
- **Localized labels (all 3 locales verified):**
  - `en.json:674-675`: aria `"Search scenarios, attributes, or testCaseId"`, placeholder `"Filter scenarios, component, testCaseId… (/)"`
  - `zh-CN.json:674-675`: aria `"搜索用例名称、属性或 testCaseId"`, placeholder `"筛选用例、组件、ID…"`
  - `zh-TW.json:674-675`: aria `"搜尋用例名稱、屬性或 testCaseId"`, placeholder `"篩選用例、組件、ID…"`
- **Active filter chip emission (`ProjectChrome.tsx:197-204, 636-672`):** Whenever `shared.q.trim()` is non-empty, `ProjectChrome` renders a removable shared filter chip (`Search: "<q>"`) in `.pj-active-chips` labeled `"Applied here"`, plus enables `"Clear shared filters"` (`L666-670`).
- **Outside-click / Escape pattern (`ProjectChrome.tsx:130-152`):** View Settings uses a non-blocking `document.addEventListener('click', ..., false)` without backdrop so outside clicks dismiss without swallowing the user's target click, and `Escape` closes and restores focus to `settingsBtnRef`.

### 3.2 State Ownership & `matchesSharedFilters()` — `prototype/src/project/state.ts`

- **`SharedFilters` (`L98-101`):** `{ attrs: Record<string, string[]>; q: string }`.
- **`hasActiveSharedFilters()` (`L137-140`):** Returns `true` if `shared.q.trim().length > 0` or any `shared.attrs[dim].length > 0`.
- **`matchesSharedFilters()` (`L190-217`):**
  1. Applies AND across dimensions in `shared.attrs`, OR within a single dimension (`L195-206`), honoring `__SUITE__` and `__UNATTRIBUTED__` sentinels and optional `ignoreDim` (for cross-facet counts in `FailuresWorkspace`).
  2. Applies **case-insensitive client-side substring `.includes(q)`** (`L208-215`) against a concatenated haystack:
     ```ts
     `${item.displayName} ${item.name} ${item.testCaseId ?? ''} ${item.suitePath} ${attrText} ${item.errorExcerpt ?? ''}`.toLowerCase()
     ```
     where `attrText` includes both `k:v` and bare `v` for all item attributes.
  - **Crucial semantic contrast vs RP cross-launch APIs:** `matchesSharedFilters()` matches substring across 6 fields in one query (including `testCaseId` substring, `suitePath`, and `errorExcerpt`) with zero network latency. ReportPortal's cross-launch APIs **cannot** perform unified single-input multi-field substring search (specifically `filter.cnt.testCaseId` is HTTP `400`, `errorExcerpt` is not a `TestItem` filter column, and `pathNames` is not substring-searchable). Therefore, silently turning `pj-global-search` into a server-side query would **break** existing local semantics and latency!

### 3.3 `shared.q` Propagation Across All 4 Workspaces

| Workspace | File & Line(s) | What `shared.q` Filters | What `shared.q` Does **NOT** Filter | Pagination / KPI Side Effects |
|---|---|---|---|---|
| **1. Overview** | `OverviewWorkspace.tsx:308-332` | `scopedAnchorItems` feeding **only** the **"What Changed Investigation Feed"** (`passed_to_failed`, `reintroduced`, `candidate_only`, `recovered`, `slow`, `unknown`). | Top KPI strip, Trend Timeline, Diagnostic strip, **and** Component Summary Matrix (`anchorGroupCollection` / `sortedMatrixRows`, `L276-306` only highlights `shared.attrs[groupBy]` at `L379`). | Zero network requests; instant `useMemo`. |
| **2. Failures** | `FailuresWorkspace.tsx:165-215` | `filterItems()` inside `basePool` (which is pre-sliced by local `failScope`: `'failed'` / `'changed'` / `'all'`) AND recomputes facet counts. | Launch-level header counts (`failCount` tab badge comes from `anchorRun.counts.failed`, `ProjectApp.tsx:1032`). | Resets local table `page` to `1` whenever `shared.q` changes (`L165-168`). |
| **3. Compare** | `CompareWorkspace.tsx:168-247` | `scopedRows = allRows.filter(r => matchesSharedFilters(r, shared))`; recomputes the **3×3 Transition Matrix**, exception bucket counts, `changesCount`, `unchangedCount`, and diff table rows so matrix and table stay 100% reconciled. Discloses `hiddenByShared`. | Baseline/candidate selector dropdowns and aggregate `ComparisonEligibility`. | Resets `diffPage` to `1` (`L244-247`). |
| **4. Stability & Timing** | `StabilityWorkspace.tsx:195, 210-296, 341-345` | `scopedCases = stabilityDto.cases.filter(c => matchesSharedFilters(c, shared))`; when `isFiltered === true`, recomputes **both KPI summary cards** (retry pass rates, durations, flaky counts) **and** detail tables (`variableOrRetried`, `regressedTests`, `slowestTests`). | `diagRows` (diagnostic launches & gaps) and `launchWallMs`. | Resets `varPage` and `timingPage` to `1` (`L341-345`). |

### 3.4 Top-Level Controller, Keyboard Shortcuts & URL Synchronization

- **State & lifecycle (`prototype/src/project/ProjectApp.tsx`):**
  - `shared` initialized from URL hash params via `parseSharedFromParams(routeParams)` (`L130`).
  - `onSearchChange={(q) => setShared((prev) => ({ ...prev, q }))}` (`L1017`) — updates immediately on every keystroke with **zero debounce** and **zero BFF calls**.
  - On project switch (`switchProjectSafely`, `L243-295`): increments `epochRef`, aborts all 6 `AbortController`s (`l1`, `l2`, `cmp`, `ev`, `hm`, `st` at `L183-199`), wipes protected state (`L201-214`), and resets `shared` to `{ attrs: {}, q: '' }` (`L271`).
  - Any future cross-launch search feature **MUST** register a 7th dedicated `AbortController` (`searchAbortRef`) inside `abortAllRequests()`, wipe its result state inside `wipeProtectedState()` and `switchProjectSafely()`, and never write into `shared.q` or `shared.attrs` unless the user explicitly chooses a local-filter action.
- **Keyboard shortcuts (complete repository inventory in `prototype/src/project/`):**
  1. **`/` (`ProjectApp.tsx:415-425`):** When `!inspectorTarget` and event target is not `input|textarea|select`, calls `e.preventDefault()` and focuses `searchInputRef.current` (`#pj-global-search`). **Note:** When a cross-launch search drawer/modal is open, the `/` handler must also guard `!searchOpen` (just like `!inspectorTarget`) so typing `/` does not steal focus behind the modal.
  2. **`Escape` (`ProjectChrome.tsx:140-144`):** Dismisses View Settings popover and restores focus to `settingsBtnRef`.
  3. **`Escape` (`EvidenceInspector.tsx:121-131`):** Native `<dialog>` `cancel` event calls `e.preventDefault(); onClose()`, restoring focus to `prevFocusRef` (captured before `showModal()` at `L105`).
  - **No `Cmd/Ctrl+K` shortcut is currently bound** in `prototype/src/project/` — available as a non-conflicting secondary shortcut if UX selects it, while keeping `/` strictly preserving instant focus on `#pj-global-search`.
- **URL hash synchronization (`prototype/src/state/route.ts` & `ProjectApp.tsx:611-645`):**
  - Hash schema: `#/project/{project}/{mode}?scope=...&win=...&group=...&anchor=...&q=...&f=k=v|k2=v2&base=...&cand=...` (`route.ts:15-33`, `state.ts:382-423`).
  - `ProjectApp.tsx:612-645` syncs context continuously via `window.history.replaceState(null, '', targetHash)` (`L628`), guarded against clobbering pending external hash navigations (`L615-616`).
  - **Important caveat (`ProjectApp.tsx:298-358`):** The `route -> state` sync effect only watches `routeProject`, `routeMode`, `routeScopeParam`, and `routeDiagParam` — it does **not** re-parse `anchor`, `q`, `f`, `base`, or `cand` on subsequent in-project `hashchange` events (only on initial mount!).
  - Opening/using cross-launch search MUST **not** modify `q`, `f`, `scope`, `win`, `group`, `anchor`, `base`, or `cand` in the hash URL. (If transient shareability is ever desired later, it must use disjoint params and never overwrite diagnostic params.)

### 3.5 Frontend API Client & Native Deep Links

- **`prototype/src/project/api.ts` (`L1-409`):** `HttpProjectQualityApi` attaches `Authorization: Bearer <token>` from `LocalStorageRpSessionAdapter`, sets `credentials: 'same-origin'` and `cache: 'no-store'`, enforces `25_000 ms` default timeout (`90_000 ms` for L3), forwards `AbortSignal`, throws `PortfolioAuthError` on `401` and `PortfolioApiError(httpStatus=403)` on `403` (triggering immediate state wipe in `ProjectApp.tsx:216-239`). Directly reusable for a new `searchExecutions()` method.
- **`prototype/src/data/rpLinks.ts` (`L1-37`):**
  - `launchUrl()` (`L13-16`): `${base}#${project}/launches/all/${launchId}` (5.x)
  - `testItemUrl()` (`L18-32`): `${base}#${project}/launches/all/${launchId}/${...pathItemIds}/${itemId}/log` (5.x)
  - `projectLaunchesUrl()` (`L34-37`): `${base}#${project}/launches/all` (5.x)
  - **Gap:** Does **not** accept a `mode: 'DEFAULT' | 'DEBUG'` parameter; ReportPortal 5.x native `DEBUG` launches live under `#${project}/userdebug/all/${launchId}` rather than `#${project}/launches/all/${launchId}`.
- **`prototype/src/data/rpEntry.ts` (`L1-100`):** Handles embedded RP iframe (`window.parent` `hashchange`, `L70-99`). RP keeps the same iframe instance alive across project switches — reinforcing that cross-launch search state **must** reset cleanly inside `switchProjectSafely()`.

---

## 4. Reusable Components, Integration Gaps & Invariants Summary

### Reusable As-Is
- `ReportPortalClient` transport, timeout, `AbortSignal`, redirect guard, `SAFE_PROJECT_RE`, `FORBIDDEN_ITEM_SORT_RE` (`bff/src/rpClient.ts`)
- `authorizeProjectViewer()` & `authScopeKey` (`bff/src/auth.ts`)
- `isStatisticalLeafItem()`, `normalizeLeafItem()`, `parseDefectSubtypes()`, `INTERNAL_ATTR_PREFIXES` (`bff/src/project/leafSelector.ts`)
- `normalizeLaunch()` (`bff/src/normalizer.ts`)
- `HttpProjectQualityApi.fetchJson()` error & abort handling (`prototype/src/project/api.ts`)
- `EvidenceInspector` `<dialog>` modal focus/Escape lifecycle & `TablePagination` component
- `testItemUrl()` / `launchUrl()` (`prototype/src/data/rpLinks.ts`, for `DEFAULT` launches)
- `SCALE-02` long-name wrapping (`overflow-wrap: anywhere` on `.pj-case-display` / `.pj-case-title`)
- Design tokens, Light/Dark theme, Compact/Comfortable density (`data-density`), `en` / `zh-CN` / `zh-TW` i18n

### Integration Gaps Requiring Explicit Design/Engineering Handling
1. **GET-only BFF boundary (`server.ts:182`, `rpClient.ts:203`):** Blocks write calls to `/api/v1/{project}/filter` unless explicitly expanded.
2. **Missing `projectRole` on `AuthorizedProjectContext` (`auth.ts:27-37`):** Needed to detect `OPERATOR` role (which RP `5.15.6` blocks from `filterId` queries).
3. **No `itemId` deep-link param in URL hash (`ProjectApp.tsx:124-145, 298-358`, `state.ts:382-405`):** In-app calls can invoke `handleOpenCaseById(launchId, itemId)`, but URL reload/sharing cannot restore an opened `EvidenceInspector`.
4. **`anchorRun` rejects all non-qualified and >400th launches (`ProjectApp.tsx:567-573`):** Silently falls back to `currentRun`!
5. **`Failures` default `failScope: 'failed'` (`state.ts:112`):** Hides `PASSED` / `SKIPPED` targets unless changed to `'all'` or opened straight into `EvidenceInspector`.
6. **`getItemEvidence()` fetches entire launch (`service.ts:890`):** Heavy for quick preview on 2,000-case launches (`7+` sequential RP pages + optional cohort scan).
7. **`rpLinks.ts` lacks `DEBUG` (`/userdebug/all/`) route branch (`rpLinks.ts:13-32`).**
8. **`parseItemAttributes()` skips tag-only attributes (`leafSelector.ts:161-162`).**

### Non-Negotiable Invariants to Preserve
- Statistical leaf predicate: `hasStats === true && hasChildren === false && statistics.executions.total === 1`.
- Physical identity: `(project, launchId, itemId)` — never deduplicate or merge by `testCaseId`.
- Exact 32-bit `testCaseHash` collision separation (`item.testCaseId === expected`).
- Fail-closed `GET /api/users` authorization on every request; `ADMIN_SEE_ALL_PROJECTS=false` default.
- Never cache partial/incomplete pagination results as complete snapshots.
- Zero mutation of `shared.q`, `shared.attrs`, `scopeId`, `windowOpt`, `groupBy`, `anchorLaunchId`, `compareState`, or `mode` while opening, querying, paginating, or dismissing cross-launch search.
- Zero regression to instant `/` focus and synchronous local `matchesSharedFilters()` filtering.
