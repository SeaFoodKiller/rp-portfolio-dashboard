# Data Correctness & Reconciliation Report — Find Test Executions

> **Status:** Phase 2 Complete — Live-Verified across **Tiers S (`1,440`), M (`10,080`), and L (`43,200`)** on `qi-fte-poc`  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Task Reference:** Section 18 (*Data Correctness Requirements*)  
> **Upstream Repositories Verified:**
> - `reportportal/service-api@5.15.6` (`5a23b218c5919b10717bbceef959804894f5d06e`)
> - `reportportal/commons-dao@5.15.8` (`8f8d4a7989b6fe839d205b3994f24e0057be4029`)
> - Existing leaf selector: `bff/src/project/leafSelector.ts:244-252` (`v0.5.7`, commit `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`)
>
> **Evidence Files:**
> - `engineering/evidence/correctness-results.json` (Tiers S, M, L)
> - `engineering/evidence/deep-probes-results.json` (Tiers M, L — `P4` edge-case probes)
> - `engineering/evidence/benchmark-results.json` (`BENCH-12`, `BENCH-13`, `BENCH-14`)
> - **Unexecuted tiers:** `XL` (`129,600` cases) and `Stress` (`300,000` cases) — **NOT executed and NOT claimed verified**.

---

## 1. Preserved Statistical Leaf & Physical Identity Contracts

No evidence justifies weakening or altering the Dashboard's canonical statistical leaf predicate (`bff/src/project/leafSelector.ts:244-252`):

```typescript
item.hasStats === true
  && item.hasChildren === false
  && item.statistics.executions.total === 1
```

**Canonical physical execution identity:**

```text
(project, launchId, itemId)
```

Distinct physical executions sharing the same `testCaseId` (whether across different launches or repeated inside the same launch) are **never merged, collapsed, or deduplicated**.

### Crucial API Mapping Discovery (`statistics$executions$total=1` Required!)
- Sending only `filter.eq.hasStats=true&filter.eq.hasChildren=false` to `GET /api/v1/{project}/item?filterId=...` **does NOT match the canonical leaf contract!** It leaks empty `SUITE` containers **and** childless `TEST` items finished as `PASSED`, because ReportPortal `5.15.6` persists both with `hasStats: true, hasChildren: false, statistics: { executions: {}, defects: {} }`.
- Adding **`filter.eq.statistics$executions$total=1`** closes all 3 empty-container leaks server-side (`raw=43,203 → exact=43,200` at Tier L) so `page.totalElements` is **100% accurate**.
- Defense-in-depth: the BFF MUST still apply `isStatisticalLeafItem(raw)` to every returned row.

---

## 2. Independent Manifest Reconciliation Results (Tiers S, M, L)

Each seeded launch in `qi-fte-poc` wrote its deterministic ground-truth physical execution tuples `(project, launchId, itemId)` into an external scratch manifest (`manifest-qi-fte-poc.json`, stored outside the repo workspace so large datasets are not committed). `bench_poc.py` paged sequentially across the entire project via Path B (`page.sort=startTime,DESC&page.sort=id,DESC`) and reconciled the **exact set of `(project, launchId, itemId)` tuples** — not merely aggregate counts!

| Dataset Tier | `DEFAULT` Launches | Expected Manifest Tuples | Raw Path B Total (no `stat=1`) | Empty Containers Leaked (no `stat=1`) | Path B Total **with** `stat=1` | Observed Exact Leaf Tuples | Scan Page Size / Pages | Duplicates Across Pages | Missing Tuples | Extra Tuples | Identity Accuracy |
|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---|
| **Tier S** | `18` | `1,440` | `1,443` | `3` | **`1,440`** | **`1,440`** | `50` / `29` pages | **`0`** | **`0`** | **`0`** | **100.00%** |
| **Tier M** | `126` | `10,080` | `10,083` | `3` | **`10,080`** | **`10,080`** | `300` / `34` pages | **`0`** | **`0`** | **`0`** | **100.00%** |
| **Tier L** | `540` | `43,200` | `43,203` | `3` | **`43,200`** | **`43,200`** | `300` / `145` pages | **`0`** | **`0`** | **`0`** | **100.00%** |
| **Tier XL** | `1,620` | `129,600` | — | — | — | — | — | — | — | — | **UNEXECUTED** |
| **Stress** | `3,000` | `300,000` | — | — | — | — | — | — | — | — | **UNEXECUTED** |

### Total Seeded Cardinality Including Non-Statistical Rows (`qi-fte-poc`)

| Tier | `DEFAULT` Stat Cases | `DEBUG` Probe Stat Cases (`D000`) | Non-Stat `SUITE` / Feature | Empty `SUITE` / `TEST` Containers (`L0000`) | Non-Stat Hooks (`BEFORE_METHOD`) | Non-Stat Nested Steps (`STEP`, `hasStats=false`) | Retry Attempts (`retry_of != NULL`) | Total `test_item` Rows | Error / Info Log Rows |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **S** | `1,440` | `10` | `73` | `3` | `290` | `290` | `36` | **`2,142`** | `200` |
| **M** | `10,080` | `10` | `505` | `3` | `722` | `722` | `90` | **`12,132`** | `497` |
| **L** | `43,200` | `10` | `2,161` | `3` | `1,378` | `1,378` | `172` | **`48,302`** | `948` |

---

## 3. Section 18 Edge-Case Verification Matrix (All 14+ Required Cases)

| # | Section 18 Edge Case | Upstream Source / Mechanism | Runtime Experiment (`qi-fte-poc`) | Tier S / M / L Observed Result | BFF Guard / Required Behavior |
|---|---|---|---|---|---|
| 1 | **Feature & Suite nodes** (populated) | `StartTestItemHandlerImpl.java:141-143` sets `treeParent.hasChildren = true` when a statistical child starts. | Full pagination scan across `73` / `505` / `2,161` `SUITE` rows. | **`0`** populated suites returned (`extraTuplesCount = 0`). | `filter.eq.hasChildren=false` excludes cleanly. |
| 2 | **Empty `SUITE` & childless `TEST` containers** | Childless `SUITE` (1) & childless `TEST` finished `PASSED` (2) store `hasStats=true, hasChildren=false, executions={}`. Path A hardcodes `ti.type='STEP'` (`TestItemRepository.java:85`). | Seeded `1` empty `SUITE` + `2` empty `TEST` containers in `L0000`; queried with and without `statistics$executions$total=1`. | Without `stat=1`: **`3` leaked** (`2` `TEST` + `1` `SUITE`). **With `stat=1`: `0` leaked** across S, M, L! | **MUST** send `filter.eq.statistics$executions$total=1` + verify in BFF (`leafSelector.ts`). |
| 3 | **Scenario nodes** (statistical leaves) | Leaf `STEP` items with `hasStats=true, hasChildren=false, executions.total=1`. | Reconciled against exact manifest `(project, launchId, itemId)`. | **`1,440/1,440`** (S), **`10,080/10,080`** (M), **`43,200/43,200`** (L). | Exact 1:1 preservation. |
| 4 | **Scenario Outline examples** (parameterized) | Each example is a distinct `test_item` row with `parameters: [{ key, value }]`. | `L0000` seeded 3 outline rows (`currency=HKD`, `USD`, `CNH`) sharing base scenario name. | **`3/3`** separate physical rows returned across S, M, L with intact `parameters[]`. | Never collapse by base name; display `paramsLabel` via existing normalizer (`RES-02`). |
| 5 | **Nested Steps (`hasStats: false`)** | `StartTestItemHandlerImpl.java:141-143` does **NOT** flip `parent.hasChildren` to `true` for `hasStats=false` children; sets `hasNestedSteps=true`. | `290` / `722` / `1,378` nested `STEP` items (`hasStats=false`). | **`0`** nested steps returned as leaves; parent leaf kept (`hasNestedSteps: true`). | `filter.eq.hasStats=true` cleanly excludes nested steps while preserving parent. |
| 6 | **Named Hooks (`BEFORE_METHOD`, `hasStats: false`)** | Same `hasStats=false` child rule as nested steps. | `290` / `722` / `1,378` `BEFORE_METHOD` hook items. | **`0`** hooks returned as leaves across S, M, L. | Cleanly excluded. |
| 7 | **Retries (`retry_of != NULL`)** | `TestItemRepositoryCustomImpl` excludes `retry_of IS NOT NULL` from top-level leaves and attaches prior attempts inside `retries[]` via resource updaters. | `36` / `90` / `172` retry attempts (`TC-CORE-001` in `L0000` has 1 retry = 2 total attempts). | **`1`** parent leaf returned with `retries.length === 1` embedded. **Quirk:** `hasRetries` boolean JSON field is **omitted/false** in `TestItemResource`! | Derive `hasRetries = (raw.retries?.length ?? 0) > 0` and `attemptCount = 1 + (raw.retries?.length ?? 0)`. Report both `finalDurationMs` and `cumulativeDurationMs` explicitly. |
| 8 | **Repeated executions & Duplicate `testCaseId`s** | `test_item` permits multiple physical rows with identical `testCaseId` in the same launch. | Each launch contains `2` independent rows sharing duplicate `testCaseId` (`2×18=36`, `2×126=252`, `2×540=1,080`). | `BENCH-13`: exact `totalElements` = **`36`** (S), **`252`** (M), **`1,080`** (L) — all `300` rows on Tier L page 1 had `300` distinct `itemId`s, and full Tier L scan proved `0` duplicate `(launchId, itemId)` across all `43,200` rows! | Never key React rows or deduplicate by `testCaseId`; key strictly by `${project}:${launchId}:${itemId}`. Flag `pageDuplicateInLaunch` strictly for visible duplicates on current page. |
| 9 | **32-bit `testCaseHash` collision** *(critical bonus edge case!)* | `FilterTarget.java:592-594` converts `filter.eq.testCaseId` via Java **32-bit `String::hashCode`** (`TEST_ITEM.TEST_CASE_HASH`). | Seeded `TC-COL-FB` and `TC-COL-Ea` (both hash to **`-1716730521`**); queried `filter.eq.testCaseId=TC-COL-FB`. | Returned **BOTH `["TC-COL-Ea", "TC-COL-FB"]`** across S, M, and L (`hashCollisionFalsePositiveConfirmed: true`)! | **MUST** post-filter exact `item.testCaseId === requestedValue` in BFF. If any row is dropped on a multi-page result (`totalPages > 1`), downgrade `totalAccuracy` to `"upper_bound"` (`totalElements: null`)! |
| 10 | **Identical Scenario Names across Launches** | Each launch holds an independent `test_item` row. | `BENCH-02_repeated` exact `filter.eq.name` across all launches. | Exact **`18`** (S), **`126`** (M), **`540`** (L) distinct rows returned. | Preserved unmerged; parent Launch context (`launchName`, `launchNumber`, `launch.attributes`) hydrated via Step 1 `GET /launch`. |
| 11 | **Deleted Launches** | `DELETE /launch/{id}` cascades in PostgreSQL immediately. | `BENCH-17` temporary ingestion launches deleted immediately before full reconciliation across S, M, L. | **`0`** ghost/extra tuples after delete across S, M, L. | Race between search & user click returns HTTP `404 target_not_found`; UI shows inline notice and keeps search results open. |
| 12 | **`INTERRUPTED` executions & launches** | `DefaultLaunchFilterProvider.java:64-68` excludes **only** `IN_PROGRESS` launches, NOT `INTERRUPTED`. | `L0017` (`#4300`, `INTERRUPTED` launch) with `4` `INTERRUPTED` leaf items. | **`4/4`** `INTERRUPTED` items returned by Path B across S, M, and L. | Disclose & allow optional `includeInterrupted` toggle (`filter.ne.status=INTERRUPTED` on Step 1 `GET /launch`). `navigation.kind` set to `'inspector-or-native'` (never promoted to `qualifiedAsc`!). |
| 13 | **`SKIPPED` scenarios & Auto-TI (`PD-DI-05`)** | ReportPortal auto-assigns `ti001` (`TO_INVESTIGATE`) to `SKIPPED` items when no explicit issue type is supplied. | `deep_probes.py` `P4` (`autoTiSkippedCheck`): probe launch with `1 SKIPPED (no issueType)` + `1 FAILED (ti001)` + `2 PASSED`. | `filter.in.issueType=ti001` returned **`['FAILED', 'SKIPPED']`** at both M & L! Adding `filter.in.status=FAILED` returned **`['FAILED']` only**! | Pair `status=FAILED` by default (or emit explicit warning) when filtering `ti001`; withhold auto-TI badge on `SKIPPED` rows (`defect: null` per `PD-DI-05`). |
| 14 | **Items without `testCaseId` (`null`)** | Nullable `test_case_id` column. | `2` leaves per launch seeded with `testCaseId: null` (`36` / `252` / `1,080`). | Exact **`36/36`** (S), **`252/252`** (M), **`1,080/1,080`** (L) returned cleanly. | Return `testCaseId: null`; UI shows muted `no testCaseId`. |
| 15 | **Inconsistent / missing / colon / tag-only attributes** | `FilterTarget.java:793-819` concatenates `LAUNCH_ATTRIBUTE` + `ITEM_ATTRIBUTE`. Saved Filters truncate values after 1st `:` (`UpdateUserFilterHandlerImpl.java:239-277`). | Seeded `L0005` missing optional launch attr; `pf.ref:batch:2026:01` colon attr; `smoke-tag-only` bare tag; `pf.env:uat` item attr inside `pf.env:sit` launch; launch-only `pf.instrument_type:EQ_CASH` queried on `/item`. | - Missing attr launch `L0005`: **`1/1`** returned.<br>- Colon attr on `GET /launch`: **`1/1`** (vs **truncated** in Saved Filter `pf.note:foo`!).<br>- Tag-only item attr: **`1/1`**.<br>- Launch-only attr on `/item` `compositeAttribute`: **LEAKED** `563` items (M) / `2,403` items (L)! | Use `GET /launch` (Strategy A+) to preserve colons; post-verify `iattr` strictly against `item.attributes` to prevent inherited launch-attr false positives! |
| 16 | **SQL `LIKE` wildcard & special character escaping (`QRY-06`)** | `Condition.java:132` calls `DSL.escape(val, '\\')`. `Condition.java:618, 710` hardcodes `,` as `VALUES_SEPARATOR`. | `deep_probes.py` `P4`: probe launch with 4 items including literal `100%` and `wildcard_check`. | `filter.cnt.name=%` matched **`1/4`**; `filter.cnt.name=_` matched **`1/4`** (`percentProperlyEscaped: true`, `underscoreProperlyEscaped: true`) at M & L! Mixed CJK `保證金` returned exact `18` / `126` / `540`. | `%` and `_` are safe literals in `filter.cnt.name`. Reject `,` inside single attribute keys/values (`400 invalid_delimiter`). |
| 17 | **Repeated query parameter (`LFLT-02`)** | `FilterCriteriaResolver.java:96, 102` reads **only `parameter.getValue()[0]`**. | `deep_probes.py` `P4`: repeated `filter.any.compositeAttribute` for 2 keys vs `1 any + 1 has`. | **Tier M:** single `any` = `84`, repeated `any` = **`84`** (2nd param silently dropped!), `any + has` = **`77`**. **Tier L:** single `any` = `360`, repeated `any` = **`360`** (dropped!), `any + has` = **`330`**. | Allow **at most 1** multi-value OR launch-attribute key natively (`filter.any.compositeAttribute`) alongside `filter.has.compositeAttribute`; reject `>= 2` OR keys (`400`) or evaluate in BFF over bounded launch list. |
| 18 | **`DEBUG` & `IN_PROGRESS` launches** | `DefaultLaunchFilterProvider.java:64-70` hardcodes `status != IN_PROGRESS` and `mode = DEFAULT`. Path A lacks both checks (`TestItemRepository.java:79-180`). | `D000` (`#4302`, `DEBUG`, `10` cases). | Path B returned **`0`**; Path A **leaked all `10/10`**. | Disclose `"Completed DEFAULT launches only; IN_PROGRESS and DEBUG excluded"`. |

---

## 4. Stable Pagination & Concurrent Ingestion Drift Analysis

### Fixed-Dataset Pagination (`BENCH-12` + Full Scan)
- Using **`page.sort=startTime,DESC&page.sort=id,DESC`** produced **100% identical row ordering** across repeated invocations (`deterministicOrderRepeatMatch: true` at S, M, L) and **`0` duplicates, `0` skipped rows** across:
  - Tier S: `29` pages (`size=50`, `1,440` rows)
  - Tier M: `34` pages (`size=300`, `10,080` rows)
  - Tier L: `145` pages (`size=300`, `43,200` rows)
- **Forbidden sorts (`BENCH-12`):** `duration`, `endTime`, and `issueType` return **HTTP `500`** at S, M, and L (`FilterTarget.java:614-629, 654-666` omit `withAggregateCriteria`). Allowed sorts: `startTime`, `name`, `id`, `status`, `type`.

### Behavior Under Concurrent Ingestion (Offset Pagination Drift)
ReportPortal `5.15.6` supports only SQL `OFFSET`/`LIMIT` pagination — there is **no cursor / keyset token**.
1. **New launch finishing between page 1 and page 2:**
   - With a naive `filterId` alone, a newly completed `DEFAULT` launch inserts rows ahead of `OFFSET = 50` (when sorting `startTime DESC`), shifting page 1's bottom rows onto page 2 (**duplicate rows across pages!**) and increasing `totalElements`.
   - **How Strategy A+ mitigates this automatically:** Because Step 1 captures the exact matched `launchId[]` snapshot (`launchSnapshotIds`) and passes `filter.in.launchId={snapshotIds}` on subsequent page flips, **newly finishing launches do NOT inject rows into an already-opened search session!** Only finishing/re-writing items inside an already-included launch (impossible once `status != IN_PROGRESS`) or deleting a launch (`DELETE /launch/{id}`) can alter page offsets.
   - **Remaining drift case (launch deletion mid-pagination):** If a launch inside `launchSnapshotIds` is deleted between page 1 and page 2, SQL `OFFSET` shrinks and rows at the page boundary can shift upward (skipping up to `deletedMatches` rows) while `totalElements` drops. Client/BFF can detect `totalElements !== prevTotalElements` and display a subtle non-blocking hint (*"Result count changed while paging — click Search to refresh"*).

---

## 5. List vs Statistics Reconciliation (`BENCH-14` — Path E Defect)

| Tier | Path B List (`L0000`, `launchesLimit=1`) | Path E `providerType=launch&launchId=4301` | Path E `providerType=filter` (real `filterId`) | Path E `providerType=filter` (fake `filterId=999999`) | Reconciles? |
|---|---:|---:|---:|---:|---|
| Pre-seed (`0` launches) | `0` | N/A | N/A | **`27,611`** | **NO — CRITICAL LEAK** |
| **Tier S** (`18` launches) | `83` (`80` + 3 empty) | **`80`** (exact!) | **`29,071`** | **`29,071`** | **NO — CRITICAL LEAK** |
| **Tier M** (`126` launches) | `83` (`80` + 3 empty) | **`80`** (exact!) | **`37,701`** | **`37,701`** | **NO — CRITICAL LEAK** |
| **Tier L** (`540` launches) | `83` (`80` + 3 empty) | **`80`** (exact!) | **`70,821`** | **`70,821`** | **NO — CRITICAL LEAK** |

Notice Tier M → Tier L increment: `70,821 - 37,701 = 33,120 = 414 × 80` — exact proof Path E sums every row in PostgreSQL across every project regardless of `filterId`, `launchesLimit`, or `projectName` (`FilterDataProviderImpl.java:62-72`). **Cross-launch statistics & dynamic facet counts via Path E are strictly prohibited.**
