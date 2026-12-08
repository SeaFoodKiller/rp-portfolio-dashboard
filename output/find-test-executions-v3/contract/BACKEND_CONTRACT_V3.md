# Master Finalized V3 Backend & Integration Contract — Cross-Launch Test Execution Search MVP

> **Document ID:** `QI-FTE-V3-BE-001` · **Version:** `3.0.0-rc2` (Stop Point 1 Finalized Contract — reconciled QA `CON-01..CON-06`)  
> **Authorization Gate:** **STOP POINT 1 ONLY** — Pre-implementation contract finalization. **ZERO** production files modified (`bff/`, `prototype/`, `deploy/`, `config/`, `seeder/`, `CURRENT_RELEASE.md`, `RELEASE_MANIFEST.json`, `output/find-test-executions-discovery/`).  
> **Authoritative Precedence:** [REPORTPORTAL_V3_AGENT_HANDOFF.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/REPORTPORTAL_V3_AGENT_HANDOFF.md) (especially lines 1–26 & 48–94). Whenever the V3 handoff conflicts with V2 discovery docs or backlog, **V3 wins** (every delta is itemized in [CONTRACT_DIFF_V2_TO_V3.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/CONTRACT_DIFF_V2_TO_V3.md)).  
> **Companion Contract Documents:**
> - [API_SCHEMA_V3.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/API_SCHEMA_V3.md) — TypeScript interfaces, wire parameter tables, 11 JSON response examples, canonical enum registry
> - [CONCURRENCY_AND_ROLLOUT_V3.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/CONCURRENCY_AND_ROLLOUT_V3.md) — Global concurrency = 1 across rolling deploys, middleware ordering, abort drain-hold, PostgreSQL timeout verification, feature flags
> - [CONTRACT_DIFF_V2_TO_V3.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/CONTRACT_DIFF_V2_TO_V3.md) — Complete V2 discovery → V3 contract delta matrix
>
> **Verified Baseline:** `v1.1-product-craft` @ `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`v0.5.7`, Helm chart `0.2.1`, rev `18`) · Target upstream: ReportPortal `26.0.7` (`reportportal/service-api:5.15.6` `5a23b218c5919b10717bbceef959804894f5d06e`, `commons-dao:5.15.8` `8f8d4a7989b6fe839d205b3994f24e0057be4029`, `service-ui:5.15.6`, `service-authorization:5.15.2`, `postgres:18.6`).  
> **Date:** `2026-12-05`

---

## 1. Scope, Boundaries & Hard Invariants

### 1.1 Product & Architectural Boundary
- **In Scope:** Single-project, read-only, bounded cross-launch discovery of individual physical test executions (`(project, launchId, itemId)`), combining Launch-level and Case-level attributes/tags, server-stabilized pagination, exact on-demand Evidence Inspector detail inspection (preserving Dashboard context), and clean return to search results. Domain-neutral (works for any project shape, including shared System Test launches and multi-instrument batch launches; zero clearing-specific hardcoding).
- **Permanently Excluded from V3 MVP:** Dual-selection compare from search, cross-project global search, full-text log search, dynamic facet counts, saved searches, Premium replication, new Dashboard Workspace / permanent nav tab, Logical Launches / new aggregated diagnostic models, per-query temporary Saved Filters (`Strategy B`), direct PostgreSQL access, new DB indexes, Redis/OpenSearch/external services.
- **Strictly Banned Upstream Endpoints:**
  - **Path E (`GET /api/v1/{project}/item/statistics?providerType=filter`) — PERMANENTLY BANNED (CRITICAL CWE-639/CWE-284):** `FilterDataProviderImpl.java:62-72` parses `filterId` and discards it without loading `UserFilter`, checking `projectId`, or invoking `DefaultLaunchFilterProvider`, delegating directly to `TestItemRepositoryCustomImpl.java:161-180` with **zero `launch.project_id` predicate**. Live-proven cross-project leak (`27,611` global rows on empty `qi-fte-poc`, `70,821` at Tier L vs `80` real).
  - **Path A (`GET /api/v1/{project}/item/search`) — BANNED:** Prefix-only (`>= 3` chars), silently drops `name` when `compositeAttribute` is present (`TestCaseSearchHandler.java:43-47`), truncates attribute values after first colon (`TestCaseSearchHandler.java:71-89`), no launch attributes / `testCaseId` / date window, hard-clamps `page.size` to `10` & rejects offset `> 300` (`PagingHandlerMethodArgumentResolver.java:46-47`), hardcodes `ti.type = 'STEP'` (dropping statistical `TEST` leaves), lacks `l.mode = 'DEFAULT'` and `l.status != 'IN_PROGRESS'` predicates (`TestItemRepository.java:79-180`, leaking `DEBUG` items including to `OPERATOR`!), returns no `totalElements`, and throws HTTP `500` on `page.sort=startTime,DESC`.
  - **Mixed Attribute Endpoint (`GET /api/v1/{project}/item/attribute/keys/all`) — BANNED for tag discovery:** `ItemAttributeRepositoryCustomImpl.java:64-96` returns a `UNION ALL` mixing Launch and Item attribute keys, breaking strict two-level source labelling.
- **Read-Only BFF Invariant:** Existing `bff/src/server.ts:182` (`method !== 'GET' && method !== 'HEAD'` → `405`) and `bff/src/rpClient.ts:203` (`method: 'GET'`) remain **100% unmodified in read-only posture**. The BFF executes **zero** `POST`, `PUT`, `PATCH`, or `DELETE` requests upstream — including **zero** Saved Filter creation/update/deletion.

### 1.2 Verified Facts vs Open Pre-GA Staging Verification
- **Discovery Evidence Only (NOT release sign-off):** V2 synthetic POC benchmarks (`BENCH-01..20`, `P1..P5`) ran through **Tier L (`540` launches / `43,200` statistical cases)** on `qi-fte-poc` (`80` cases/launch) using sandbox account `nick` (temporarily promoted to `ADMINISTRATOR`). **Tiers `XL` (`129,600` cases) and `Stress` (`300,000` cases) are `UNEXECUTED`.**
- **Mandatory Post-Implementation Staging Gates (Handoff lines 101–107):**
  1. Real non-admin viewer verification (`MEMBER`, `CUSTOMER`, `PROJECT_MANAGER`, `OPERATOR`), plus unassigned `403`, demotion, and revocation. (`ADMIN` recorded separately.)
  2. Page-by-page reconciliation against production-shaped data (typical project, dense `500–2,000`-case launches, multi-page, rare combined tags, fallback, exact detail, cancel).
  3. Concurrent CI ingestion soak (`>= 60 s` repeated per arm: no-search baseline vs `c = 1` search), measuring write throughput via confirmed writes + readback/ack, P95 latency, `429` rate, errors, and PostgreSQL query cancellation / `statement_timeout`.
  4. Release thresholds: ingestion throughput drop **`<= 10%`**, normal-load **`429 < 5%`**, Tier L first page **`P95 <= 3 s`**, complex query **`P95 <= 8 s`**.

---

## 2. Minimal BFF Endpoint Surface

All routes live strictly under the same-origin `/portfolio/api/projects/:project/` prefix (permitted by existing CSP `connect-src 'self'` at [bff/src/server.ts:61-62](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/server.ts#L61-L62)), accept **`GET` and `HEAD` only** (`405` otherwise), validate `:project` against `SAFE_PROJECT_RE = /^[a-zA-Z0-9_.-]+$/` ([bff/src/auth.ts:87](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/auth.ts#L87), [bff/src/rpClient.ts:116](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/rpClient.ts#L116)), emit **`Cache-Control: private, no-store`**, **`Pragma: no-cache`**, **`Vary: Authorization`**, and reuse existing `SECURITY_HEADERS` ([bff/src/server.ts:51-55](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/server.ts#L51-L55)).

| # | Route | Purpose | Primary Upstream Calls | Concurrency Policy |
|---|---|---|---|---|
| 1 | **`GET /portfolio/api/projects/:project/executions/search`** | Bounded cross-launch search (fresh page 1 or opaque continuation cursor). | `GET /api/users` → `GET /v1/{p}/filter[/{id}]` → `GET /v1/{p}/launch` → `GET /v1/{p}/item?filterId=...` (or serial `filter.eq.launchId={id}` for Path D). | **Acquires global slot (`MAX_CONCURRENT_SEARCHES = 1`, non-blocking → `429 search_busy`).** |
| 2 | **`GET /portfolio/api/projects/:project/items/:itemId/evidence`** | Existing on-demand detail endpoint ([bff/src/server.ts:331-356](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/server.ts#L331-L356)), extended with optional `mode=search_preview` (default `full` preserved for Dashboard compatibility). | `GET /api/users` → `GET /v1/{p}/launch/{launchId}` → `GET /v1/{p}/item/{itemId}` → `GET /v1/{p}/log?filter.eq.item={itemId}&page.size=20` (+ cached `/v1/project/{p}`). | Lightweight PK/single-item read; **does NOT consume the global search slot**. Strictly on-demand (zero batch prefetch). |
| 3 | **`GET /portfolio/api/projects/:project/executions/facets`** *(Optional)* | Bounded tag key/value autocomplete suggestions explicitly split into `launch` vs `item` source. **Never complete value set; zero dynamic counts.** Manual input works identically if disabled or busy. | `GET /api/users` → bounded `GET /v1/{p}/launch/attribute/{keys\|values}` and/or `GET /v1/{p}/item/attribute/{keys\|values}` (cached `60 s` per `effectiveAuthScopeKey`). | Uncached upstream calls share global slot (`tryAcquire` → `429 search_busy` so manual input stays unobstructed and DB contention stays `<= 1`). |

> **Full wire parameter tables, TypeScript DTOs, and JSON payload examples are in [API_SCHEMA_V3.md](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/API_SCHEMA_V3.md).**

---

## 3. Query Parameters, Bounds & Strict Whitelist Validation

### 3.1 Fresh Search vs Continuation Requests
- **Fresh Search (no `cursor`):** Validates all filter parameters, `sort`, `pageSize`, and optional `page=1`. Sending `page > 1` without `cursor` returns **`400 cursor_required`** — clients may NEVER issue unpinned deep-offset queries without a server-created session.
- **Continuation Request (`cursor` present):** `cursor` is an opaque server-side token identifying an active `SearchSession` and target page position. If the client omits filter params, the session's bound criteria apply automatically. If the client echoes filter params, their canonical normalized hash MUST equal `session.normalizedCriteriaHash`; any mismatch returns **`400 cursor_criteria_conflict`**.
- **Strict Parameter Whitelist:** Any query parameter not listed in [API_SCHEMA_V3.md §1.1](file:///Users/nick/Documents/rp-portfolio-discovery/output/find-test-executions-v3/contract/API_SCHEMA_V3.md#11-search-endpoint-query-parameters) is **rejected with `400 unknown_parameter`**.
- **Explicitly Forbidden Client Scope Parameters (Major V2 → V3 Security Fix):**
  - `launchSnapshotIds`, `launchIds`, `filter.in.launchId` → **`400 client_launch_ids_forbidden`** (clients are strictly forbidden from submitting a Launch ID list to pin or widen scope).
  - `savedFilterId`, `filterId` → **`400 client_filter_id_forbidden`** (only the project's pre-provisioned `qi-all-default-launches` filter may be used).
  - Legacy V2 `field`, `op`, `q` → **`400 unknown_parameter`** (replaced by explicit `scenarioName` and `testCaseId` parameters to eliminate `field=testCaseId&op=cnt` ambiguity at the schema level).
  - `directLaunchId` / `launchId` on `/executions/search` → **NOT supported in V3 MVP** (`400 unknown_parameter`; see §3.4 for the `DEBUG`/`IN_PROGRESS` exclusion delta).

### 3.2 Text Query Rules (`scenarioName` OR `testCaseId`)
| Parameter | Semantics | Length & Character Bounds | Validation Errors |
|---|---|---|---|
| `scenarioName` | **Case-insensitive substring** (`filter.cnt.name` → upstream `ILIKE '%...%'` with `DSL.escape(val, '\\')` at `Condition.java:132`). | Raw length `<= 400` UTF-16 code units. No ASCII control chars (`U+0000..U+001F`, `U+007F`). Outer whitespace trimmed before upstream forwarding; internal whitespace preserved. Must contain **`>= 2` non-whitespace characters** (`trimmed.replace(/\s+/g, '').length >= 2`). | `400 text_too_long` (`> 400`) · `400 invalid_control_character` · `400 scenario_name_too_short` (`1` non-ws char or whitespace-only when param present & non-empty). |
| `testCaseId` | **Case-sensitive exact match** (`filter.eq.testCaseId` upstream hash lookup **+ exact string post-filter in BFF**). Partial/contains (`cnt`) matching is unsupported (`FilterTarget.java:592-594`, RP `errorCode 40011`). | Raw length `<= 400` UTF-16 code units. No ASCII control chars. Must contain **`>= 1` non-whitespace character** if supplied non-empty. Exact string preserved (no case folding!). Leading/trailing whitespace rejected (`400 invalid_test_case_id`) to prevent mismatch against `leafSelector.ts:267` (`.trim()`). | `400 text_too_long` (`> 400`) · `400 invalid_control_character` · `400 invalid_test_case_id` (whitespace-only or leading/trailing whitespace). |
| **Mutual Exclusivity** | Handoff L52: accepts `scenarioName` **OR** `testCaseId`. | At most **one** may be non-empty on a given request. | **`400 mutually_exclusive_query_fields`** (`fields: ["scenarioName", "testCaseId"]`). |

### 3.3 Time Window (`launch.startTime`) & Mandatory Empty-Text Narrowing Rule
- **Filter Field:** Always applies to **`launch.startTime`** on Step 1 `GET /api/v1/{project}/launch?filter.btw.startTime=<fromMs>,<toMs>` (epoch milliseconds; avoids ISO colon characters).
- **Default Window:** **`14 days`** (`14 × 86,400,000 = 1,209,600,000 ms`) ending at `serverNowMs` when neither `window` nor `fromMs`/`toMs` is supplied.
- **Hard Maximum Window:** **`90 days`** (`90 × 86,400,000 = 7,776,000,000 ms`). Exceeding `90` days returns **`400 window_exceeds_max`**.
- **Supported Forms (mutually exclusive — mixing `window` with `fromMs`/`toMs` returns `400 conflicting_time_window`):**
  1. Preset `window` ∈ **`{'24h', '7d', '14d', '30d', '90d'}`** (any other value → `400 invalid_time_window`).
  2. Custom range `fromMs` AND `toMs` (both required as positive base-10 integer epoch ms strings; partial pair → `400 incomplete_time_range`; `fromMs < 946_684_800_000` [2000-01-01T00:00:00Z] or `fromMs > toMs` → `400 invalid_time_range`; `toMs > serverNowMs + 86_400_000` [allows 24h client-timezone end-of-day normalization] → `400 invalid_time_range`; `toMs - fromMs > 7_776_000_000` → `400 window_exceeds_max`).
  3. Optional `windowExplicit`: `'true' | 'false'` (must NOT be `'true'` when both `window` and `fromMs`/`toMs` are omitted → `400 invalid_parameter`).
- **Explicit Window Determination (`isExplicitWindow`):**
  - Both `window` and `fromMs`/`toMs` omitted → auto-default `14d`, **`isExplicitWindow = false`**.
  - `window` ∈ `{'24h', '7d', '30d', '90d'}` (unless `windowExplicit=false`) → **`isExplicitWindow = true`**.
  - `fromMs` + `toMs` provided (unless `windowExplicit=false`) → **`isExplicitWindow = true`**.
  - `window=14d` **with `windowExplicit=true`** → **`isExplicitWindow = true`** (user deliberately confirmed/selected the 14-day window as their narrowing condition).
  - `window=14d` **without `windowExplicit=true`** → **`isExplicitWindow = false`** (prevents a client that always serializes the default `window=14d` from accidentally bypassing the automatic-default rejection!).
- **Empty-Text Rule (Handoff L53):** When BOTH `scenarioName` and `testCaseId` are empty/omitted, the request MUST include **at least one** explicit narrowing criterion:
  1. `isExplicitWindow === true`
  2. `launchName` (non-empty)
  3. `lattr` (`>= 1` valid Launch tag)
  4. `iattr` (`>= 1` valid Case tag)
  5. `status` (strict non-empty proper subset of the 4 allowed statuses: `1 <= distinctCount <= 3`; selecting all 4 statuses does not narrow)
  6. `issueType` (`>= 1` valid defect locator)
  7. `hasRetries` (`'true'` or `'false'`)
  - **Non-qualifying parameters:** Automatic default `14d` window alone, `includeInterrupted=true` (widens scope!), `sort`, `pageSize`, `page`, `fallbackMode`, `refresh`.
  - **Violation:** Returns **`400 narrowing_required`** with structured guidance.

### 3.4 Launch Scope, Status Whitelist & V2 `directLaunchId` Delta
- **`launchName`:** Optional case-insensitive substring (`filter.cnt.name` on Step 1 `GET /launch`). Max `400` chars, no ASCII control chars; trimmed outer whitespace; if present & non-empty must have `>= 1` non-whitespace char (`400 invalid_launch_name` if whitespace-only; `400 text_too_long` if `> 400`).
- **`includeInterrupted`:** Boolean `'true' | 'false'`, **default `'false'`** *(changed from V2 default `true`!)*.
  - When `false` (default): only completed normal `DEFAULT` launches (`status` ∈ `{'PASSED', 'FAILED'}`).
  - When `true`: includes completed `INTERRUPTED` `DEFAULT` launches (`status` ∈ `{'PASSED', 'FAILED', 'INTERRUPTED'}`).
  - **Upstream mapping + BFF post-check:** Send `filter.in.status=PASSED,FAILED` (or `PASSED,FAILED,INTERRUPTED` when `true`) on Step 1 `GET /launch` **and** defensively assert `launch.mode === 'DEFAULT' && launch.status !== 'IN_PROGRESS'` and `SearchableLaunchStatus` allowlist (`PASSED | FAILED`, plus `INTERRUPTED` when `includeInterrupted=true`) in BFF. `STOPPED` and `CANCELLED` (grouped in `INCOMPLETE_STATUSES` at `bff/src/project/analytics.ts:64` and `bff/src/normalizer.ts:16`) are excluded from cross-launch search results in MVP (`CON-06` alignment with `SearchableLaunchStatus` in `API_SCHEMA_V3.md`). *(Pre-GA staging check `TC-STG-002`: confirm whether RP `5.15.6` emits `STOPPED`/`CANCELLED` on `GET /launch` and whether `filter.in.status` is accepted; if not, send `filter.ne.status=INTERRUPTED` when `false` and filter strictly in BFF.)*
- **Complete Exclusion of `DEBUG` and `IN_PROGRESS` (V2 `directLaunchId` Delta):**
  - V2 `QUERY_CONTRACT.md:74` exposed `launchId` (`directLaunchId`) routing to single-launch Path D to allow searching inside `DEBUG` and `IN_PROGRESS` launches.
  - **V3 Handoff L54 overrides V2:** *"默认只查已结束的 `DEFAULT` Launch，显式标识是否纳入 `INTERRUPTED`。排除 `DEBUG`、`IN_PROGRESS`."*
  - Accordingly, **V3 cross-launch search excludes `DEBUG` and `IN_PROGRESS` launches in ALL paths (Strategy A+ AND Path D)** and removes `directLaunchId`/`launchId` from `/executions/search`. Even if a single launch finishes/transitions mid-flight or is inspected via Path D, any launch with `mode !== 'DEFAULT'` or `status === 'IN_PROGRESS'` is strictly excluded. Users inspecting live `IN_PROGRESS` or `DEBUG` launches use the existing Project Dashboard diagnostic track or Native ReportPortal.
- **Item `status` Whitelist:** Optional repeatable or CSV subset of **`PASSED | FAILED | SKIPPED | INTERRUPTED`** (strict uppercase; empty tokens like `FAILED,` or unknown values like `IN_PROGRESS` / `failed` → **`400 invalid_status`**). Mapped to `filter.in.status=...`.
- **Optional Item `issueType`:** Repeatable/CSV subset of defect locators matching `/^[a-z]{2}[a-z0-9_]{1,40}$/` (max `10` locators; invalid syntax → `400 invalid_issue_type`). **PD-DI-05 Auto-TI Guard:** Because ReportPortal `5.15.6` auto-assigns `ti001` to `SKIPPED` items (live-verified `P4`), whenever any `ti*` locator is supplied *without* excluding `SKIPPED` from `status`, BFF executes the query as submitted AND appends warning code `skipped_auto_ti_included` (while withholding auto-TI `defect: null` on returned `SKIPPED` rows per `PD-DI-05`).
- **Optional Item `hasRetries`:** `'true' | 'false'` (any other value → `400 invalid_parameter`). Mapped to `filter.eq.hasRetries=...`.

### 3.5 Sort Whitelist & Gating Rules
| Sort Key | Upstream `page.sort` | V3 MVP Status | Error if Requested | Gate Requirement to Enable |
|---|---|---|---|---|
| **`startTime_desc`** *(default)* | `startTime,DESC` + `id,DESC` | **ENABLED** | — | Verified deterministic across 145 Tier L pages (`0` dups); re-verify in staging with production-shaped data + Path D k-way merge. |
| `startTime_asc` | `startTime,ASC` + `id,ASC` | **DISABLED (gated)** | `400 sort_not_enabled` | Verify BOTH upstream Strategy A+ SQL AND Path D k-way merge comparator + cross-page ordering in staging. |
| `name_asc` / `name_desc` | `name,ASC\|DESC` + `id,ASC\|DESC` | **DISABLED (gated)** | `400 sort_not_enabled` | Verify PostgreSQL `en_US.utf8` collation (confirmed in `postgresql.conf`) matches Path D JS merge order across ASCII, case, punctuation & CJK — otherwise Path D cross-page order diverges from Strategy A+! |
| `status_asc` / `status_desc` | `status,ASC\|DESC` + `id,ASC\|DESC` | **DISABLED (gated)** | `400 sort_not_enabled` | Verify on live `postgres:18.6` whether `DSL.max(TEST_ITEM_RESULTS.STATUS)` (`FilterTarget.java:613`) sorts by PostgreSQL **`status_enum` ordinal** vs alphabetical (`D-05`), and align Path D comparator + cross-page tests. |
| `duration_*`, `endTime_*`, `issueType_*` | *(throws HTTP `500` upstream)* | **PERMANENTLY FORBIDDEN** | `400 unsupported_sort` | Upstream `FilterTarget.java:614-629, 654-666` lacks `withAggregateCriteria` (PostgreSQL `GROUP BY` error). |
| Any other value | — | **REJECTED** | `400 invalid_sort` | Strict allowlist only. |

### 3.6 Pagination Parameter Bounds
- `pageSize`: strict integer whitelist **`25 | 50 | 100`**, default **`50`**. Any other value → `400 invalid_page_size`.
- `page`: integer **`1..200`**, default **`1`**. `< 1` or non-integer → `400 invalid_page`; `> 200` → **`400 page_depth_exceeded`** (caps max logical offset at `20,000` rows even at `pageSize=100`).

---

## 4. Two-Level Tag Parsing, Validation & Encoding (`lattr` & `iattr`)

### 4.1 Cardinality Limits & Source Separation
- **`lattr` (Launch-level tags):** Repeatable query parameter, **max `8` raw entries** per request (`> 8` → **`400 too_many_launch_attributes`**). Evaluated strictly on Step 1 `GET /api/v1/{project}/launch`.
- **`iattr` (Case/Item-level tags):** Repeatable query parameter, **max `5` raw entries** per request (`> 5` → **`400 too_many_item_attributes`**). Sent to Step 2 `GET /api/v1/{project}/item` as `filter.has.compositeAttribute` **AND post-verified strictly against `raw.attributes` (item's own attributes/bare tags)** to eliminate upstream launch-attribute inheritance (`FilterTarget.java:793-819` merged `LAUNCH_ATTRIBUTE` + `ITEM_ATTRIBUTE`, leaking `563` items at Tier M and `2,403` at Tier L).
- **Cross-level & cross-key logic:** `(all lattr clauses) AND (all iattr clauses)`. Different keys within the same level are **`AND`**.

### 4.2 Exact Parsing Grammar (ABNF / EBNF)
Each raw `lattr` or `iattr` value is UTF-8 percent-decoded by Node `URL.searchParams.getAll('lattr' | 'iattr')` (note: enforce max count BEFORE deduplication to prevent parameter-flood DoS).

```ebnf
attr_entry  = kv_attr | bare_tag ;
kv_attr     = attr_key ":" attr_value ;        (* split on FIRST ":" only! *)
bare_tag    = safe_segment_no_colon ;          (* contains NO ":" *)

attr_key    = safe_char_no_colon , { safe_char_no_colon_or_space } , [ safe_char_no_colon ] ;
attr_value  = safe_char_with_colon , { safe_char_with_colon_or_space } , [ safe_char_with_colon ] ;

(* Prohibited characters anywhere in attr_key, attr_value, or bare_tag:
   - "," (U+002C) — hardcoded VALUES_SEPARATOR in commons-dao Condition.java:618, 710
   - ASCII control chars U+0000..U+001F and U+007F
   - Leading or trailing whitespace (U+0020, \t, Unicode \s) in key, value, or bare_tag
   Length bounds (UTF-16 code units, verified after decoding):
   - Total raw entry: 1..256
   - attr_key: 1..128 (must NOT start with internal prefixes `pf.seed_` or `seed_`, leafSelector.ts:25)
   - attr_value / bare_tag: 1..128
*)
```

**Parsing & Rejection Rules:**
| Input Example | Parsed Result / Error | Exact Error Code |
|---|---|---|
| `pf.env:sit` | `{ kind: 'kv', key: 'pf.env', value: 'sit' }` | Valid |
| `pf.ref:batch:2026:01` | `{ kind: 'kv', key: 'pf.ref', value: 'batch:2026:01' }` *(all colons after the 1st preserved!)* | Valid |
| `smoke-tag-only` | `{ kind: 'tag', key: null, value: 'smoke-tag-only' }` *(bare tag)* | Valid |
| `region:hk,sg` | Comma `,` ambiguous with `VALUES_SEPARATOR` (`Condition.java:618, 710`) | **`400 comma_not_supported`** |
| `a,b` (bare tag w/ comma) | Comma `,` ambiguous with `VALUES_SEPARATOR` | **`400 comma_not_supported`** |
| `""` or `"   "` | Empty entry | **`400 invalid_attribute_syntax`** |
| `:sit` | Empty key (colon at index 0) | **`400 invalid_attribute_empty_key`** |
| `pf.env:` | Empty value (colon at last index) | **`400 invalid_attribute_empty_value`** |
| `pf.env: sit` or ` pf.env:sit` | Leading/trailing whitespace in key or value | **`400 invalid_attribute_whitespace`** |
| `pf.seed_batch:01` | Internal seed prefix (`leafSelector.ts:25`) | **`400 forbidden_internal_attribute`** |
| `"k:v\n"` | Control character (`\u0000..\u001F`, `\u007F`) | **`400 invalid_control_character`** |
| Key `> 128` or value `> 128` | Exceeds ReportPortal attribute length bound | **`400 attribute_too_long`** |
| Exact duplicate `pf.env:sit` ×2 | Counted against raw max (`8`/`5`), then deduplicated cleanly to 1 clause | Valid *(note emitted in debug/normalized hash only)* |
| Bare tag containing literal `:` | Indistinguishable from `key:value` in RP's `compositeAttribute` grammar | Parsed as `kv` if non-empty before & after first `:`; **known upstream limit** — literal-colon bare tags cannot be encoded unambiguously in RP `5.15.6` `compositeAttribute`. |

> **Staging check note:** Verify exact `item_attribute.key` / `item_attribute.value` PostgreSQL column limits and behavior of special chars (`+`, `&`, `#`, `%`, `_`, `/`, `\`, `;`, quotes, CJK, emoji) against real RP `5.15.6` projects (`Condition.java` parses `compositeAttribute` using exact PostgreSQL text-array operators `@>` / `&&`, not `LIKE`).

### 4.3 Same-Key `OR` Rules (Launch vs Case)
- **Launch side (`lattr`):**
  1. Partition deduplicated entries into `bareTags` (`kind === 'tag'`) and `kvGroups: Map<string, string[]>` (case-sensitive exact `key`).
  2. Identify `multiValueKeys = [...kvGroups.entries()].filter(([, vals]) => vals.length >= 2)`.
  3. **`multiValueKeys.length === 0`:** All `kv` pairs (`${key}:${value}`) + `bareTags` (`${value}`) join with `,` into a single `filter.has.compositeAttribute` (`AND`).
  4. **`multiValueKeys.length === 1`:** That single key's pairs (`k:v1,k:v2,...`) join with `,` into **`filter.any.compositeAttribute`** (same-key `OR`). All remaining single-value `kv` pairs + `bareTags` join with `,` into **`filter.has.compositeAttribute`** (`AND`). Live-verified at Tier M (`77` hits) and Tier L (`330` hits) in `P4`.
  5. **`multiValueKeys.length >= 2`:** **REJECT immediately with `400 too_many_launch_or_keys`** (`fields: ["lattr"]`, `details: { maxOrKeys: 1, suppliedOrKeyCount: N }` — note: do NOT leak sensitive attribute values in logs!). Root cause: `FilterCriteriaResolver.java:96, 102` reads **only `parameter.getValue()[0]`**, silently dropping any repeated `filter.any.compositeAttribute` query parameter!
  6. Note: Multiple `bareTags` (`key === null`) are always **`AND`** in `filter.has.compositeAttribute` (never same-key `OR`).
- **Case side (`iattr`):**
  - Handoff L58: *"Case 侧不承诺同键 OR"*.
  - If two distinct deduplicated `iattr` clauses share the **same `key`** (e.g. `iattr=component:auth&iattr=component:margin`), **REJECT with `400 item_same_key_unsupported`** (`fields: ["iattr"]`). This prevents silent semantic drift where users expect same-key `OR` (matching Launch side) while upstream `filter.has.compositeAttribute` executes `AND`. *(Trade-off flagged in Stop Point 1 summary: multi-valued same-key `AND` on a single item can be re-evaluated in v1.1 if needed.)*
  - All `iattr` entries (distinct-key `kv` + `bareTags`) join with `,` into `filter.has.compositeAttribute` on Step 2 `GET /item`, **AND** are post-verified strictly against each returned item's own `raw.attributes` array:
    - For `kv` (`key`, `value`): `raw.attributes.some(a => a.system !== true && typeof a.key === 'string' && a.key === key && a.value === value)`.
    - For `bare_tag` (`value`): `raw.attributes.some(a => a.system !== true && (a.key === undefined || a.key === null || a.key === '') && a.value === value)`.
    - **Existing code gap caught:** [bff/src/project/leafSelector.ts:154-169](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/leafSelector.ts#L154-L169) currently skips bare tags (`if (!key) continue;` at `L162`). V3 implementation MUST extract keyless tags separately into `tags: string[]` so bare-tag post-filtering and rendering both work accurately.

### 4.4 Escaping & Upstream URL Encoding Rules
- **`filter.cnt.name` (`scenarioName`, `launchName`):** Upstream `Condition.java:132` calls `DSL.escape(val, '\\')` automatically (live-verified `P4`: `%` matched `1/4`, `_` matched `1/4`). **BFF MUST NOT backslash-escape `%` or `_` prior to sending**, because doing so causes double-escaping (`\\%`) and breaks literal substring matching of `"100%"` or `"wildcard_check"`.
- **Percent-encoding:** Construct upstream query strings using `encodeURIComponent` (RFC 3986, encoding space as `%20`, `%` as `%25`, `&` as `%26`, `+` as `%2B`, `=` as `%3D`, `#` as `%23`, CJK as UTF-8 `%XX%YY%ZZ`). Keep `,` unencoded **strictly** as the BFF-inserted `VALUES_SEPARATOR` between already-validated tokens (and never inside any token, since commas inside tokens were rejected at §4.2!). Note: verify `:` (`:` vs `%3A`) with `URLSearchParams`/Spring MVC in unit + staging tests — both decode identically in Spring `HttpServletRequest.getParameterMap()`, while keeping `,` literal avoids double byte expansion (`1 B` vs `3 B` per separator) inside `filter.in.launchId`!
  - Example: `pf.ref:batch:2026:01` + `pf.env:sit` → `filter.has.compositeAttribute=pf.ref%3Abatch%3A2026%3A01,pf.env%3Asit`.
  - Example: `scenarioName = "100% margin_calc 保證金"` → `filter.cnt.name=100%25%20margin_calc%20%E4%BF%9D%E8%AD%89%E9%87%91`.

### 4.5 Optional Bounded Tag Suggestion Endpoint (`GET /executions/facets`)
- **Explicit Source Separation:** Query param `source=launch|item|both` (default `both`). Response returns separate `launch` and `item` arrays with `source: "launch" | "item"` on every section.
- **Honesty Metadata:** Every facet list (`launch` / `item`) includes `complete: false`, `countsAvailable: false`, `truncated: boolean`, `maxItems: 50` (per `ExecutionFacetListDto` in `API_SCHEMA_V3.md`). **Zero counts are ever returned.**
- **Upstream Bounds (mitigating un-`LIMIT`-ed RP autocomplete SQL at `ItemAttributeRepositoryCustomImpl.java:99-160`):**
  - Max `50` keys returned per source; max `50` values returned when `key` is specified (`key` required to request values).
  - Optional `q` prefix/substring filter (`<= 100` chars, no control chars) passed as `filter.cnt.attributeKey` / `filter.cnt.attributeValue`.
  - Max `2` upstream HTTP calls per `/executions/facets` request (e.g. keys for launch + keys for item; or values for 1 launch key / 1 item key). Never calls `/item/attribute/keys/all`.
  - Strips internal keys (`pf.seed_*`, `seed_*`).
  - Cached **`60 s`** per `${effectiveAuthScopeKey}:${project}:facets:${source}:${key}:${q}` (never shared across users/roles; evicted on `403`).
  - **Manual input independence:** The search endpoint `/executions/search` has zero dependency on `/executions/facets`. If `/executions/facets` is disabled, returns `429`, or times out, users type `key:value` or bare tags directly without restriction.

---

## 5. Primary Execution Path — Strategy A+

### 5.1 Step-by-Step Execution Flow (Fresh Page 1)
1. **Anchor Filter Pre-Use Discovery & Exact Validation (§5.2)** — `GET /v1/{project}/filter?filter.eq.name=qi-all-default-launches` (or `GET /v1/{project}/filter/{configuredId}` if pinned in Helm config).
   - If valid → record `(project → filterId)` in in-process `observedConfiguredProjects` and proceed.
   - If tampered/modified → **`409 anchor_filter_modified`** (unless caller explicitly passed `fallbackMode=bounded_path_d`!).
   - If deleted (configured in config or previously observed) → **`409 anchor_filter_deleted`** (unless `fallbackMode=bounded_path_d`!).
   - If never configured → check Path D eligibility (§6).
   - If viewer is non-admin `OPERATOR` → still proceed to Step 1 `GET /launch`, then route to Path D (`operator_filter_id_restricted`, §6) rather than firing a doomed `filterId` call!
2. **Step 1 — Authorized Project Launch Resolution (`GET /api/v1/{project}/launch`):**
   - Query params:
     - `filter.btw.startTime=<fromMs>,<toMs>`
     - `filter.in.status=PASSED,FAILED` (if `includeInterrupted=false`) or `PASSED,FAILED,INTERRUPTED` (if `true`)
     - `filter.cnt.name=<launchName>` (if supplied)
     - `filter.has.compositeAttribute=<andTokens>` (if any)
     - `filter.any.compositeAttribute=<singleOrKeyTokens>` (if 1 multi-value launch key)
     - Deterministic sort: **`page.sort=startTime,DESC&page.sort=id,DESC`**
     - `page.page=1&page.size=200` (single call captures up to `MAX_LAUNCHES_PER_QUERY = 200` launches plus `page.totalElements` = `candidateLaunchCount`!).
   - Defensive BFF filter on every row in `content[]`: discard any row failing `mode === 'DEFAULT'`, `status !== 'IN_PROGRESS'`, status allowlist (`includeInterrupted`), or valid numeric `id`.
   - If `0` matching launches remain → return immediately with empty `items: []`, `totalElements: 0`, `totalAccuracy: 'exact'`, `hasNext: false` (zero Step 2 call!).
3. **Horizon Check (`anchorHorizonLimit = 2,000`):**
   - Because `DefaultLaunchFilterProvider` joins against the top `launchesLimit` (`2,000`) completed `DEFAULT` launches sorted by the anchor filter's `orders` (`startTime DESC, number DESC`), any matched launch ranked older than `#2,000` in the project would be **silently dropped by `INNER JOIN`** (live-proven `P1` at Tier M rank `126` and Tier L rank `540`).
   - **How BFF detects out-of-horizon launches without full project scans:**
     - Issue a lightweight `1`-row rank-boundary probe `GET /v1/{project}/launch?page.page=2000&page.size=1&page.sort=startTime,DESC&page.sort=number,DESC` **ONLY when** Step 1 indicates the query could reach old launches — specifically, read project total completed launches via `page.page=1&page.size=1` (or reuse `totalAvailableLaunches` if `<= 2000`; when `totalCompletedLaunches <= anchorHorizonLimit`, **0** launches can exceed the horizon!).
     - When `totalCompletedLaunches > anchorHorizonLimit`: fetch the `#2,000` boundary launch (`page.page=2000&page.size=1&page.sort=startTime,DESC&page.sort=number,DESC` — returns `horizonCutoffStartTimeMs` and `horizonCutoffNumber`). Exclude any Step 1 matched launch strictly older than `(horizonCutoffStartTimeMs, horizonCutoffNumber)` (incrementing `horizonExcludedCount`), and add **`'anchor_horizon_exceeded'`** to `coverage.truncationReasons`!
     - *(Tie edge case: if multiple launches tie on the exact millisecond `horizonCutoffStartTimeMs` and we cannot prove whether a tied launch fell inside or outside rank `2,000`, treat tied launches conservatively or note `horizonBoundaryAmbiguous` and emit `'anchor_horizon_exceeded'`.)*
4. **Launch Cap (`<= 200`) & Exact Upstream Encoded URL Length Guard (`<= 4,096` ASCII Bytes):**
   - Start with `selectedIds` (newest `<= MAX_LAUNCHES_PER_QUERY = 200` in-horizon launches). If `candidateLaunchCount > 200`, append **`'launch_cap_exceeded'`** to `truncationReasons`.
   - Build exact upstream request target string:
     `target = "${apiBasePath}/v1/${encodeURIComponent(project)}/item?${encodedQueryString}"`
   - Measure **`Buffer.byteLength(target, 'ascii')`** (after strict ASCII percent-encoding).
   - **Hard ceiling:** **`<= 4,096` bytes** (leaves `>= 4,096` bytes of headroom beneath embedded Tomcat's verified `8,192`-byte HTTP header/request-line cap [`P2`: `1,400` synth IDs / `7,151 B` = `200`; `1,600` synth IDs / `8,151 B` = `400`] to safely accommodate long production `Authorization: Bearer <JWT>` headers + `Host` + `Accept` + proxy headers!).
   - **Why CJK queries require dynamic trimming:** A `400`-char CJK `scenarioName` encodes to `400 × 3 UTF-8 bytes × 3 ASCII chars/byte = 3,600 ASCII bytes`! Even `100` 6-digit launch IDs (`700 B`) would push the URL to `~4,500 B > 4,096 B`.
   - **Deterministic greedy trimming:** If `byteLength(target) > 4096`, pop the **oldest** launch IDs from the tail of `selectedIds` until `byteLength(target) <= 4096`. Record `urlTrimmedCount` and append **`'upstream_url_budget_exceeded'`**. If **even `selectedIds.length === 1`** exceeds `4,096` bytes, fail immediately with **`400 query_url_too_long`** (never issue an oversized request or return fake `0` results!).
   - Always report all 4 numbers distinctly in `coverage`:
     - `candidateLaunchCount` (exact Step 1 `page.totalElements` matching launch criteria)
     - `coveredLaunchCount` (`selectedIds.length` actually queried in Step 2)
     - `anchorHorizonLimit` (`2000`)
     - `maxLaunchCap` (`200`)
     *(plus `horizonExcludedCount` and `urlTrimmedCount`!)*
5. **Step 2 — Cross-Launch Item Query (`GET /api/v1/{project}/item`):**
   - Fixed required parameters:
     - `filterId=<validatedAnchorFilterId>`
     - `launchesLimit=<anchorHorizonLimit>` (`2000`)
     - `isLatest=false` *(NEVER `true` — `QueryUtils.java:45-65` applies `DISTINCT ON (launch.name)`, hiding prior runs!)*
     - `filter.in.launchId=<id1,id2,...>` (server-pinned `selectedIds` only!)
     - `filter.eq.hasStats=true`
     - `filter.eq.hasChildren=false`
     - `filter.eq.statistics$executions$total=1` *(closes all 3 empty-container leaks live-proven at S/M/L!)*
     - `page.sort=startTime,DESC&page.sort=id,DESC`
     - `page.page=<upstreamPage>&page.size=<scanPageSize>`
   - Optional filters: `filter.cnt.name`, `filter.eq.testCaseId`, `filter.in.status`, `filter.in.issueType`, `filter.eq.hasRetries`, `filter.has.compositeAttribute` (`iattr`).
   - Defensive verification on every returned row:
     1. `selectedIdSet.has(row.launchId)` (guards against any upstream join anomaly or cross-launch drift; unexpected foreign `launchId` fails request with `502 upstream_integrity_error`!).
     2. `isStatisticalLeafItem(row)` (`hasStats === true && hasChildren === false && statistics.executions.total === 1`).
     3. If `testCaseId` set: exact **case-sensitive** `row.testCaseId === requestedTestCaseId` (eliminates 32-bit `String::hashCode` collisions like `TC-COL-FB` vs `TC-COL-Ea` both hashing to `-1716730521`!).
     4. If `iattr` set: exact match against `row.attributes` (item's own `key:value` and bare tags, excluding inherited launch attributes!).
   - Run bounded post-filter refill loop if filtered page has `< pageSize` rows (§8.2).
   - *(Optional `SEARCH_ANCHOR_POSTCHECK=true`):* Lightweight `GET /v1/{project}/filter/{id}` corroboration check after Step 2 completes (§5.3).
   - Store server-side `SearchSession` and return opaque `cursor` tokens.

### 5.2 Exact Anchor Saved Filter Validation Spec (`qi-all-default-launches`)
Because ReportPortal `5.15.6` has **zero owner check** on Saved Filters (`UpdateUserFilterHandlerImpl.java:127-135`, `DeleteUserFilterHandlerImpl.java:51-62` — any assigned member including `OPERATOR` can edit or delete any project filter!), the BFF **MUST re-validate `qi-all-default-launches` immediately BEFORE EVERY actual use** — both on Page 1 **AND** on every single continuation page (`GET /item?filterId=...`). **Cross-request TTL caching of anchor-filter validity is FORBIDDEN in V3.**

An anchor filter JSON resource passes validation **if and only if ALL 6 assertions hold**:
1. `id`: positive safe integer (`Number.isInteger(f.id) && f.id > 0`).
2. `name`: exact string match `f.name === expectedName` (default `'qi-all-default-launches'`, case-sensitive).
3. `type`: exact string match `f.type === 'Launch'` *(verify exact JSON casing `'Launch'` vs `'launch'` on staging `GET /v1/{p}/filter`; reject `'TestItem'`, `'Log'`, etc.)*.
4. `conditions`: `Array.isArray(f.conditions) && f.conditions.length === 1` — **zero** extra, hidden, or negated conditions!
5. `conditions[0]`:
   - `filteringField === 'number'`
   - `condition === 'gte'`
   - `value === '1'` (exact string `'1'`; reject `'10'`, `'0'`, `'1,2'`, `''`, etc.)
   - No `negative: true` (or `!gte` prefix).
6. `orders`: `Array.isArray(f.orders) && f.orders.length >= 1` AND **`f.orders[0].sortingColumn === 'startTime' && f.orders[0].isAsc === false`** *(prevents subtle horizon-inversion tampering where an attacker keeps `number gte 1` intact but flips sort to `startTime ASC`, causing `launchesLimit=2000` to slice the OLDEST 2,000 launches instead of the NEWEST 2,000! If `f.orders[1]` exists, require `sortingColumn === 'number' && isAsc === false` or `sortingColumn === 'id' && isAsc === false`.)*

*(Lookup note: `GET /v1/{project}/filter?filter.eq.name=qi-all-default-launches&page.size=5` — if `content.length > 1` [unexpected given `existsByNameAndProjectId`], fail closed with `409 anchor_filter_modified`! On continuation pages, fetch `GET /v1/{project}/filter/{session.anchorFilterId}` directly by pinned ID to immediately detect delete-and-recreate!)*

### 5.3 Anchor Filter Integrity, TOCTOU Race & Targeted Test Design

| Scenario | Observable Signal | BFF Behavior | Provability Classification |
|---|---|---|---|
| **1. Condition modified before request** (e.g. `number gte 100`, extra `pf.env:sit`, `type: TestItem`, or `orders` flipped to `startTime ASC`) | Pre-use `GET /filter` fails assertions 1–6. | Fail closed **`409 anchor_filter_modified`**. (User may explicitly retry with `fallbackMode=bounded_path_d`.) | **Provably detected** |
| **2. Filter deleted before Page 1** (when declared in config OR previously observed in-process) | `GET /filter` returns empty / `404`. | Fail closed **`409 anchor_filter_deleted`**. (See §6.2 vs `never_configured`.) | **Provably detected** *(within restart boundary for undeclared projects)* |
| **3. Filter deleted mid-pagination (between Page 1 & Page 2)** | Continuation pre-check `GET /filter/{session.anchorFilterId}` returns `404`. | Invalidate session, fail closed **`409 anchor_filter_deleted`**. | **Provably detected** |
| **4. Filter deleted & recreated with SAME name (NEW `id`) between Page 1 & Page 2** | Continuation pre-check `GET /filter/{session.anchorFilterId}` returns `404` while lookup by name finds `newId !== session.anchorFilterId`. | Invalidate active session, return **`409 anchor_filter_recreated`** (prompting fresh Page 1 search). Fresh Page 1 accepts `newId` if assertions 1–6 pass (updating `observedConfiguredProjects`). | **Provably detected** |
| **5. TOCTOU — Deleted between pre-check (`T1`) and `GET /item` (`T2`)** | Step 2 `GET /item?filterId={id}` returns upstream `404` (`errorCode: 40421`). | Fail closed **`409 anchor_filter_deleted`**. Never fall back silently. | **Provably detected** |
| **6. TOCTOU — Modified between `T1` and `T2`, left modified at `T3`** | (a) If `SEARCH_ANCHOR_POSTCHECK=true`: post-use `GET /filter/{id}` fails assertions 1–6. (b) On continuation page: `rawTotalElements` drops unexpectedly vs `session.initialRawTotalElements`. | Discard response and return **`409 anchor_filter_modified`** (if post-check enabled) OR flag `consistencyStatus: 'drift_detected'` on total shift. | **Provably detected** *(with post-check enabled; ~15–20 ms overhead)* |
| **7. TOCTOU — Modified after `T1`, queried during `T2`, AND reverted identically to `number gte 1` + `startTime DESC` before `T3`** | `T1` sees valid spec; `T3` sees identical valid spec. ReportPortal `5.15.6` has **no** `version` / `ETag` / `updatedAt` sequence counter on `UserFilter` and no atomic validate-and-query endpoint! | **UNPROVABLE from an HTTP-only read-only client.** BFF cannot detect an ABA modify-and-revert that restores exact fields between `T1` and `T3` unless `T2`'s `totalElements` visibly differs from a prior page of the same session. | **Unprovable transient change** *(honestly declared boundary — cannot be claimed eliminated!)* |

**Targeted Automated & Staging Test Design (Vitest fake RP server + isolated staging project):**
1. `TC-AF-01 (Modify condition)`: Mutate `number gte 1` → `number gte 5` or append second condition → assert `409 anchor_filter_modified`, zero `GET /item` issued.
2. `TC-AF-02 (Modify sort order)`: Keep `number gte 1`, change `orders[0].isAsc = true` → assert `409 anchor_filter_modified`.
3. `TC-AF-03 (Modify type)`: Change `type: 'TestItem'` → assert `409 anchor_filter_modified`.
4. `TC-AF-04 (Delete configured filter)`: Remove filter with `expected: true` → assert `409 anchor_filter_deleted` (does NOT auto-fallback to Path D without `fallbackMode=bounded_path_d`).
5. `TC-AF-05 (Delete observed-only filter before restart)`: Page 1 succeeds, delete filter, fresh Page 1 → assert `409 anchor_filter_deleted`.
6. `TC-AF-06 (Delete & recreate mid-session)`: Page 1 uses `id=10`, delete `10` & create valid `id=11` with same name → Page 2 returns `409 anchor_filter_recreated`; new Page 1 succeeds with `id=11`.
7. `TC-AF-07 (TOCTOU delete between T1 & T2)`: Fake RP intercepts `GET /filter/10` → `200 valid`, then returns `404 (40421)` on `GET /item?filterId=10` → assert `409 anchor_filter_deleted`.
8. `TC-AF-08 (TOCTOU modify between T1 & T2, caught at T3)`: With `SEARCH_ANCHOR_POSTCHECK=true`, fake RP mutates filter right after `T1` → assert `T3` catches drift and returns `409 anchor_filter_modified` without exposing narrowed rows.
9. `TC-AF-09 (TOCTOU ABA modify-and-revert documentation test)`: Fake RP narrows `T2` response and reverts before `T3` — explicitly asserts that if `T2` returns valid subset rows within `selectedIds` on Page 1, HTTP-only BFF cannot detect ABA revert (while on Page 2, `rawTotalElements` drop sets `consistencyStatus: 'drift_detected'`).

---

## 6. Bounded Fallback Path — Path D

### 6.1 Strict Eligibility Matrix (Zero Unauthorized / Silent Fallbacks)
Path D executes **ONLY** under these **3 exact conditions**:

| Trigger Code (`fallbackReason`) | Exact Condition Required | Allowed? |
|---|---|---|
| **`anchor_filter_never_configured`** | `authorizeProjectViewer` succeeded (`200`) AND Step 1 `GET /launch` succeeded (`200`) AND project is classified **`never_configured`** (§6.2). | **Yes** (auto-fallback, explicitly disclosed) |
| **`operator_filter_id_restricted`** | `authorizeProjectViewer` succeeded (`200`) AND Step 1 `GET /launch` succeeded (`200`) AND either: (i) `userRole !== 'ADMINISTRATOR' && projectRole === 'OPERATOR'`, **OR** (ii) `GET /filter/{id}` returned `200` valid AND `GET /item?filterId={id}` returned **`403`** AND a single-launch confirmation `GET /item?filter.eq.launchId={firstId}&page.size=1` returns **`200`**. | **Yes** (auto-fallback, explicitly disclosed) |
| **`explicit_user_opt_in`** | `authorizeProjectViewer` succeeded (`200`) AND Step 1 `GET /launch` succeeded (`200`) AND caller explicitly supplied **`fallbackMode=bounded_path_d`** (e.g., recovering from `409 anchor_filter_modified` or `409 anchor_filter_deleted`). | **Yes** (explicit user opt-in, explicitly disclosed) |

**Conditions That MUST NEVER Trigger Fallback:**
- Missing/invalid/expired token (`401`) → immediate **`401 unauthorized`**.
- Unassigned project / `ADMIN_SEE_ALL_PROJECTS=false` (`403`) → immediate **`403 project_forbidden`**.
- `GET /launch` returns `403` → immediate **`403 project_forbidden`**.
- `GET /item?filterId={id}` returns `403` AND single-launch `GET /item?filter.eq.launchId={firstId}` ALSO returns `403` → immediate **`403 forbidden`** (general access denial, NOT `filterId`-only restriction!).
- `409 anchor_filter_modified` without `fallbackMode=bounded_path_d` → immediate **`409 anchor_filter_modified`**.
- `409 anchor_filter_deleted` without `fallbackMode=bounded_path_d` → immediate **`409 anchor_filter_deleted`**.
- `409 anchor_filter_recreated` on continuation page → immediate **`409 anchor_filter_recreated`**.
- Upstream `502` / `503` / `504` / timeout / network failure on Strategy A+ → immediate **`502` / `504`** (never mask an outage behind degraded `K <= 18` results!).

### 6.2 Distinguishing `configured_filter_deleted` vs `never_configured` (100% Read-Only)
Evaluated strictly in precedence order without writing to ReportPortal or PostgreSQL:
1. **Declarative Helm / ConfigMap Registry (authoritative, survives pod restarts):** Optional `searchAnchorFilters` map in `streams.yaml` (e.g. `clearing: { expected: true, filterId: 42 }`). If `expected === true` (or `filterId` is set) and the filter is absent (`GET /filter` empty or `GET /filter/{filterId}` → `404`), classify as **`configured_filter_deleted`** → **`409 anchor_filter_deleted`**.
2. **Active Continuation Session Pin:** `SearchSession.anchorFilterId` was validated on Page 1. If missing on Page 2+ → **`configured_filter_deleted`** → **`409 anchor_filter_deleted`**.
3. **In-Process Observed Registry (`observedConfiguredProjects: Map<string, { filterId: number; lastSeenAtMs: number }>`):** Populated whenever any authorized request observes a valid `qi-all-default-launches` filter in `project`. If a later request in the same pod lifetime finds it gone → **`configured_filter_deleted`** → **`409 anchor_filter_deleted`**.
4. **Default:** Not declared, not pinned in session, never observed by this process → **`never_configured`** → eligible for automatic Path D fallback (`fallbackReason: 'anchor_filter_never_configured'`).

> **Honest Stateless Restart Edge Case:** For an *observed-only* project **omitted** from `searchAnchorFilters` in Helm ConfigMap, if an anchor filter was provisioned, observed by the BFF, the BFF pod restarted (wiping in-memory `observedConfiguredProjects`), and the filter was deleted before the first post-restart request, the restarted BFF **cannot distinguish** deletion from `never_configured` using read-only `/filter` queries alone. **Operational requirement:** Production/pilot runbooks MUST record `searchAnchorFilters.<project>.expected: true` in Helm values when provisioning `qi-all-default-launches`.

### 6.3 Serial Bounded K-Way Merge & Per-Launch Multi-Page Cursor Specification
- **Hard Launch Cap:** **`PATH_D_MAX_LAUNCHES = 18`** (takes newest `min(candidateLaunchCount, 18)` completed `DEFAULT` launches from Step 1 sorted `startTime DESC, id DESC`). If `candidateLaunchCount > 18`, emit `truncationReasons: ['fallback_launch_cap_exceeded']`.
- **Criteria Preservation:** Path D MUST forward the **exact original submitted criteria** (`scenarioName` OR `testCaseId`, `status`, `issueType`, `hasRetries`, `iattr`, `launchName`, `lattr`, `window`/`fromMs`/`toMs`, `includeInterrupted`). **NEVER** widen project, status, `includeInterrupted`, `DEBUG`/`IN_PROGRESS` exclusion, or time window!
- **Strict Serial Execution (`concurrency = 1`):** Inside the single acquired global search slot, Path D fetches **one upstream `GET /api/v1/{project}/item?filter.eq.launchId={id}` request at a time** — zero parallel fan-out! (Tier L `P3` measured `K = 18` sequential `c = 1` at `482.7 ms` P95 with zero parallel DB contention.)
- **Upstream Leaf Parameters on Every Per-Launch Call:**
  `filter.eq.launchId={L_i}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&page.sort=startTime,DESC&page.sort=id,DESC&page.page={nextUpstreamPage}&page.size={chunkSize}` (`chunkSize = Math.min(100, postFilterActive ? Math.max(pageSize, 50) : pageSize)`).
- **Per-Launch Cursor State (Stored Server-Side in `SearchSession`):**
  ```typescript
  interface PathDLaunchCursor {
    launchId: number;
    nextUpstreamPage: number;          // 1-based; increments on each upstream page fetch
    upstreamTotalPages: number | null; // populated on first fetch
    upstreamTotalElements: number | null;
    exhausted: boolean;                // true once nextUpstreamPage > upstreamTotalPages AND buffer empty
    failed: boolean;                   // true if an upstream error hit this launch
    failureCode: 'timeout' | 'not_found' | 'forbidden' | 'http_error' | null;
    buffer: ExecutionSearchItemDto[];  // post-filtered, strictly sorted DESC, unemitted lookahead rows
    bufferIndex: number;               // next unemitted index in buffer
    droppedByPostFilter: number;
  }
  ```
- **Global K-Way Merge Algorithm (Guaranteed Strict `startTime DESC, itemId DESC` Across Pages):**
  ```text
  emitted = []
  callsUsedThisRequest = 0
  rowsScannedThisRequest = 0

  while emitted.length < pageSize:
    // Phase 1: Ensure every active (non-exhausted, non-failed) launch has a verified head row.
    for cursor of cursors (in deterministic order 0..K-1):
      while !cursor.exhausted && !cursor.failed && cursor.bufferIndex >= cursor.buffer.length:
        if callsUsedThisRequest >= PATH_D_MAX_UPSTREAM_CALLS_PER_REQUEST (36)
           OR rowsScannedThisRequest >= PATH_D_MAX_ROWS_SCANNED_PER_REQUEST (1800)
           OR remainingDeadlineMs() < 150:
          mark budgetExhausted = true
          break both loops
        fetch GET /item?filter.eq.launchId={cursor.launchId}&page.page={cursor.nextUpstreamPage}...
          with timeout = min(10_000, remainingDeadlineMs()) and reqAbort.signal
        if 401 -> abort immediately and return 401
        if abort -> abort immediately (trigger DRAIN_HOLD!)
        if 403/404/5xx/timeout ->
          if cursor.launchId is first call and 403 (role check) -> return 403
          mark cursor.failed = true, cursor.failureCode = ...; record failedLaunchIds.push(cursor.launchId)
          break inner while (continue other launches with partial_coverage disclosure!)
        callsUsedThisRequest += 1
        rowsScannedThisRequest += raw.content.length
        cursor.nextUpstreamPage += 1
        cursor.upstreamTotalPages = raw.page.totalPages
        cursor.upstreamTotalElements = raw.page.totalElements
        apply leaf guard + exact testCaseId + exact item.attributes post-filter + session seenKeys dedup
        append survivors to cursor.buffer (sorted startTimeMs DESC, itemId DESC)
        if cursor.nextUpstreamPage > raw.page.totalPages OR raw.content.length === 0:
          if cursor.bufferIndex >= cursor.buffer.length: cursor.exhausted = true

    if budgetExhausted:
      break  // Do NOT emit unverified out-of-order rows past an unrefilled launch head!

    // Phase 2: Select global maximum head across all launches with unemitted rows.
    pick best = argmax over cursors with bufferIndex < buffer.length
      by comparator(a, b):
        (Date.parse(a.startTime) - Date.parse(b.startTime)) || (a.itemId - b.itemId)
    if no cursor has bufferIndex < buffer.length:
      break  // All non-failed launches fully exhausted!

    row = best.buffer[best.bufferIndex++]
    if best.bufferIndex >= best.buffer.length:
      best.buffer = []        // reclaim consumed rows promptly
      best.bufferIndex = 0
      if best.upstreamTotalPages !== null && best.nextUpstreamPage > best.upstreamTotalPages:
        best.exhausted = true
    session.seenKeys.add(`${row.launchId}:${row.itemId}`)
    emitted.push(row)
  ```
- **Why this prevents duplicates, skips, and global-order inversion across multi-page requests:**
  - Suppose Launch A has 120 newer matches and Launch B has 10 matches interleaved on Page 2. Because `cursor[A]` advances independently to page 2/3 while `cursor[B]` holds its unemitted head at `bufferIndex = 0`, Page 2 resumes **exactly** at the next global `(startTime DESC, itemId DESC)` tuple!
  - If an item is deleted upstream from Launch A mid-session (shifting `OFFSET` upward), `session.seenKeys` guarantees zero duplicate emissions, while checking `raw.page.totalElements !== cursor.upstreamTotalElements` detects shrinkage and flags `consistencyStatus: 'drift_detected'`.
- **Failure & Partial Coverage Disclosure:**
  - If **ALL** `K` launches failed: return `502 upstream_unavailable` (or `504 upstream_timeout` if deadline expired before emitting any verified row on Page 1).
  - If **SOME** (`1..K-1`) launches failed OR `budgetExhausted === true`: emit only rows verified strictly in order up to the stop point (if `> 0`), set `coverage.complete = false`, `coverage.failedLaunchIds = [...]`, `coverage.unscannedLaunchIds = [...]`, `pagination.totalAccuracy = 'partial_coverage'`, `totalElements = null`, append `'partial_launch_failure'` and/or `'scan_budget_exceeded'` / `'deadline_exceeded'` to `truncationReasons`, and set `hasNext = true` if unscanned/buffered rows remain so the user can retry/narrow.
- **Session Memory Footprint Bound:** At `chunkSize <= 50` (when `pageSize <= 50`) or `100` (`pageSize = 100`), worst-case buffered unemitted rows per Path D session is `<= 18 × 100` rows (reclaimed as consumed). With `PATH_D_MAX_ACTIVE_SESSIONS = 20` (LRU eviction) inside the pod's `256 MiB` limit ([values.yaml:45](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/values.yaml#L45)), total Path D buffer memory stays bounded well under `~35 MiB`.

---

## 7. Physical Identity, Leaf Predicate & Detail Flow

### 7.1 Canonical Physical Identity & Statistical Leaf Purity
- **Canonical Result Key:** **`(project, launchId, itemId)`** (wire string key `${project}:${launchId}:${itemId}`).
  - Distinct physical items sharing the same `testCaseId` (either across launches OR repeated within the same launch, e.g. Scenario Outline or duplicate run) **MUST** remain separate rows — never merged, grouped, or keyed by `testCaseId`.
  - `pageDuplicateInLaunch: boolean` is `true` strictly when `>= 2` rows **on the current returned page** share `(launchId, testCaseId)` (never claims full-launch cardinality without scanning the full launch).
- **Double-Enforced Statistical Leaf Predicate:**
  - Upstream SQL (required on BOTH Strategy A+ and Path D):
    `filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1`
  - BFF Response Assertion ([bff/src/project/leafSelector.ts:244-252](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/leafSelector.ts#L244-L252)):
    ```typescript
    item.hasStats === true
      && item.hasChildren === false
      && Number(item.statistics?.executions?.total ?? 0) === 1
    ```
  - Excludes populated `SUITE`s, empty childless `SUITE`s & childless `TEST`s, non-statistical `BEFORE_METHOD`/`AFTER_METHOD` hooks (`hasStats: false`), and non-statistical nested `STEP`s (`hasStats: false`) while preserving statistical `TEST` leaves and parent leaves with `hasNestedSteps: true`.
- **32-bit `testCaseHash` Collision Elimination:** `FilterTarget.java:592-594` maps `filter.eq.testCaseId` via Java `String::hashCode`. Every row returned for a `testCaseId` query MUST satisfy exact **case-sensitive** equality `raw.testCaseId === requestedTestCaseId` (live-proven on `TC-COL-FB` vs `TC-COL-Ea`, hash `-1716730521`).
- **Retry Model Preservation:** Earlier attempts (`retry_of != NULL`) are excluded as primary rows by upstream SQL and returned strictly embedded inside `raw.retries[]`. Because RP `5.15.6` omits the `hasRetries` boolean in `TestItemResource` JSON, derive `hasRetries = (raw.retries?.length ?? 0) > 0` and `attemptCount = 1 + (raw.retries?.length ?? 0)` (note `leafSelector.ts:278-280`), reporting both `finalDurationMs` and `cumulativeDurationMs` explicitly.
- **Attribute Hygiene:** Strip internal prefixes `pf.seed_*` and `seed_*` ([leafSelector.ts:25](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/leafSelector.ts#L25)) from both `item.attributes` and `launch.attributes`. Return item `attributes: Record<string, string[]>` (key:value) **and** item `tags: string[]` (bare tags without key) strictly from the item's own `raw.attributes` (never merged with launch attributes!). Return launch `attributes` and `tags` separately under `item.launch`.

### 7.2 Detail Flow, Dashboard Context Preservation & Exact Gaps in Existing Code
**V3 Requirement (Handoff L42 & L76):**
- Clicking a scenario name directly opens the **exact execution detail** inside the reused **`EvidenceInspector`**, with a clearly visible **`← Back to search results`** control.
- Opening detail from cross-launch search **MUST preserve** the underlying Project Dashboard's:
  - active **`Workspace`** (`mode`), **`Scope`** (`scopeId`), **`Anchor Launch`** (`anchorLaunchId`), **`Baseline`** (`anchorBaseline`), and **`shared` filters** (`shared.q`, `shared.attrs`).
  - *(Major V2 → V3 delta! V2's primary action switched `scopeId` + `anchorLaunchId` + `mode = 'failures'`.)*
- When in-app evidence is capability-restricted or unavailable, provide a native ReportPortal deep link constructed from `pathNames.itemPaths[]` already present on every search result row (zero N+1 calls!):
  `#/{project}/launches/all/{launchId}/{...pathItemIds}/{itemId}/log` ([prototype/src/data/rpLinks.ts:18-32](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/data/rpLinks.ts#L18-L32)).
- **Strictly On-Demand Evidence:** The results page **MUST NOT** batch-prefetch `/items/:itemId/evidence`, `/log`, or full-launch leaf lists for visible rows.
- **Re-Authorization & Exact Ownership on Detail Open:**
  Every detail open re-runs `authorizeProjectViewer` (`GET /api/users`) and verifies exact **`(project, launchId, itemId)`** ownership:
  1. Launch exists in `project` (`GET /v1/{project}/launch/{launchId}` → `404 target_not_found` if deleted or foreign; `403 item_forbidden` if restricted).
  2. Launch obeys V3 mode/status boundary (`mode === 'DEFAULT' && status !== 'IN_PROGRESS'`; if `DEBUG` or `IN_PROGRESS` is requested under `mode=search_preview`, return **HTTP `404 target_excluded_launch`** — standardized to `404` alongside `target_not_found`, `target_launch_mismatch`, and `target_not_statistical_leaf` per `API_SCHEMA_V3.md`, avoiding separate `422` handling and executing strictly *after* upstream launch authorization so `OPERATOR` on `DEBUG` still fails closed with `403 item_forbidden`).
  3. Item exists in `project` (`GET /v1/{project}/item/{itemId}` → `404 target_not_found` if deleted/foreign).
  4. **`rawItem.launchId === requestedLaunchId`** — if mismatched, return **`404 target_launch_mismatch`**.
  5. **`isStatisticalLeafItem(rawItem) === true`** — if not a statistical leaf, return **`404 target_not_statistical_leaf`**.
  6. **NEVER substitute** a same-name execution, a same-`testCaseId` sibling, a retried child attempt, or the Dashboard's `currentRun`!
  7. Unavailable / deleted (`404`), unauthorized (`403`), or failed evidence (`502`/`504`) displays **explicit row-level UX guidance** while keeping the search results open so the user can continue inspecting other executions — **except** `403 project_forbidden` (lost project access) or `401 unauthorized`, which MUST immediately abort in-flight requests and wipe cached search results & detail!

#### Verified Code Audit — Exact Gaps in Existing `v0.5.7` Evidence Stack
| Baseline File & Line | Verified Current Behavior | Gap for V3 Cross-Launch Search | Required V3 Contract Addition |
|---|---|---|---|
| [bff/src/server.ts:331-356](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/server.ts#L331-L356) | `GET /items/:itemId/evidence?launchId=&baselineId=` requires `itemId` and `launchId`. | No `mode` param; returns plain `{ error, message }` without distinguishing `project_forbidden` vs `item_forbidden` vs `target_launch_mismatch`. | Add optional `mode=full\|search_preview` (default `full` for backwards compatibility). Emit canonical V3 error codes (`404 target_not_found`, `404 target_launch_mismatch`, `404 target_not_statistical_leaf`, `404 target_excluded_launch`, `403 project_forbidden`, `403 item_forbidden`). |
| [bff/src/project/service.ts:887-925](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/service.ts#L887-L925) | `getItemEvidence` calls `resolveOverviewAndLaunches` (up to **6** upstream calls incl. 400-launch scan + broken `listDebugLaunches` at `rpClient.ts:327`), then `getLaunchLeavesCached` (downloads **ALL** leaves of `launchId`, capped at `50 × 300 = 15,000` at `leafSelector.ts:438`), PLUS baseline launch leaves, PLUS up to **20 cohort launches' leaves** (`L981-994`). | Heavy N-page overhead on dense (`2,000`-case) launches; fails with false `404` if item sits beyond `15,000` leaves; triggers broken `rpClient.ts:327`; auto-assigns a prior qualified `baselineLaunch` to `INTERRUPTED` launches inside a governed stream (`L900-915`) unless `baselineId=none`. | Implement fast **3–4 call `mode=search_preview`**: `getLaunch` + `getItem` (verifying `raw.launchId === launchId && isStatisticalLeafItem(raw)`) + `listItemLogs(size=20)` + cached `getProject` subtypes. Compute `launchContext` (`diagnosticKind`, `qualified`, `excludedReason`, `inOverviewWindow`) cleanly without scanning 400 launches or fabricating a baseline for non-qualified / `> 400th` launches (`baselineLaunchId: null`, using canonical `EvidenceBaselineStatus` from `API_SCHEMA_V3.md`: `'not_applicable_excluded_launch' \| 'outside_window' \| 'deferred_preview'` in `search_preview`, and `'loaded' \| 'none_in_cohort'` in `full`). |
| [bff/src/project/service.ts:928-943](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/service.ts#L928-L943) | `listItemLogs` catches non-401/abort errors and silently returns `logs: []`. | Indistinguishable from "execution genuinely produced 0 logs". | Add `logsStatus: 'loaded' \| 'empty' \| 'unavailable'` (when upstream log call fails with `403`/`5xx`/timeout, return item metadata + `logsStatus: 'unavailable'` + native RP link). |
| [bff/src/project/leafSelector.ts:154-169](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/leafSelector.ts#L154-L169) | `parseItemAttributes` skips bare tags (`if (!key) continue;` at `L162`). | Bare item tags (`smoke-tag-only`) are invisible in `EvidenceInspector` and cannot be matched for `iattr`. | Add parallel `parseItemBareTags(raw.attributes): string[]` populating optional `tags?: string[]` on `LeafTestItem` (and required `tags: string[]` on `ExecutionSearchItemDto`). |
| [bff/src/project/leafSelector.ts:124-152, 313](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/leafSelector.ts#L124-L152) | `parseIssue` returns `ti001` defect verbatim even on `SKIPPED` items. | Exposes RP auto-TI on `SKIPPED` executions (`PD-DI-05`). | Withhold `ti*` auto-TI badge on `SKIPPED` search rows (`defect: null`, `autoTiSuppressed: true`); preserve consistent display in `EvidenceInspector`. |
| [prototype/src/project/components/EvidenceInspector.tsx:33-48, 327-329](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/components/EvidenceInspector.tsx#L33-L48) | Renders only `Close ×`; no `tags[]` chips (`L387-406`); no launch-exclusion notice for `target.kind === 'case'` (`INTERRUPTED`/`adhoc`/`obs:unmatched`/`>400th`); `onComparePair` (`L608-616, 690-701`) mutates Dashboard `mode` to `'compare'`. | Lacks explicit `← Back to search results` affordance; hides bare tags & Dashboard exclusion context; unguarded Compare click breaks context preservation. | Add optional `returnToSearchLabel` + `onReturnToSearch`, render `tags[]`, display `launchContext` banner when excluded/`INTERRUPTED`/`>400th`, and hide/clearly label workspace-changing Compare action when opened from search. |
| [prototype/src/project/ProjectApp.tsx:746-750, 227-235](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/ProjectApp.tsx#L746-L750) | `handleFatalAuthOrForbidden` wipes ALL protected state on ANY `403`. | Must wipe on `403 project_forbidden` (revoked project access), but a hypothetical item-level `403 item_forbidden` should render a row-level error without destroying other accessible results. | Route `error === 'project_forbidden'` → full wipe; `error === 'item_forbidden'` / `target_not_found` / `target_launch_mismatch` → row-level notice inside search surface. |
| [prototype/src/project/ProjectApp.tsx:567-573, 996-1007](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/ProjectApp.tsx#L567-L573) | `onScopeChange` clears `anchorLaunchId`; `anchorRun` silently falls back to `currentRun` if launch is excluded or `> 400th`. | Not triggered by primary detail open in V3 (since V3 preserves Dashboard context!), **but** if an optional secondary `"Open launch in Dashboard"` link is offered, it MUST only appear when `navigation.canAnchorInDashboard === true` and perform an atomic React batch. | Keep primary click strictly in-place (`EvidenceInspector`, zero `scopeId`/`anchorLaunchId`/`mode`/`shared` mutation). |

---

## 8. Pagination, Server-Side Sessions & Result Consistency

### 8.1 Opaque Server-Side Continuation Session (Replaces V2 `launchSnapshotIds`)
- Clients receive opaque `nextCursor` (and optional `prevCursor`) strings formatted as `s1.<base64url(32 random bytes)>` — containing **zero** search terms, **zero** launch IDs, **zero** user identity, and **zero** Bearer token material.
- Sessions reside strictly in a bounded server-side LRU `Map<string, SearchSession>`:
  - `SEARCH_SESSION_TTL_MS = 300_000` (**5 minutes**, sliding reset on valid continuation access, hard absolute ceiling `15 minutes` `900_000 ms`).
  - `SEARCH_MAX_SESSIONS = 128` global (with sub-cap `PATH_D_MAX_ACTIVE_SESSIONS = 20`, plus per-viewer cap `8` to stop one user from evicting everyone else's cursors!).
- **Fields Bound Inside `SearchSession` (Immutable Once Created):**
  - `viewerLogin` (`user.userId`)
  - `effectiveGlobalRole` (`user.userRole`)
  - `effectiveProjectRole` (`assignedProjects[project].projectRole`)
  - `effectiveAuthScopeKey` (SHA-256 hex, §9.1)
  - `project`
  - `normalizedCriteriaHash` (SHA-256 of canonical sorted normalized parameters)
  - `executionMode` (`'strategy_a_plus' | 'path_d_bounded'`)
  - `fallbackReason` (`FallbackReason | null`)
  - `anchorFilterId` (`number | null`)
  - `resolvedLaunchIds` (`readonly number[]`, server-captured in Step 1)
  - `launchMetaById` (`Record<number, LaunchSummaryLite>`)
  - `candidateLaunchCount`, `coveredLaunchCount`, `horizonExcludedCount`, `urlTrimmedCount`
  - `strategyState` (Strategy A+ `nextUpstreamPage`, `bufferedRows`, `initialRawTotalElements`, `cumulativeDroppedCount` **OR** Path D `perLaunchCursors[]`, plus `seenKeys: Set<string>`)
  - `currentPage`, `pageSize`, `emittedPageCount`
- **Security Checks on Every Continuation Request:**
  1. Run `authorizeProjectViewer` FIRST. (Revoked membership → `403 project_forbidden` + delete all sessions for `(viewerLogin, project)`!)
  2. Look up `cursor` → `session`. If absent, expired, evicted, or **owned by a different `viewerLogin` or different `project`** → return **`410 search_session_expired`** (avoids cross-user session-existence oracle!).
  3. If same `viewerLogin` and `project`, **but** `effectiveGlobalRole`, `effectiveProjectRole`, or `effectiveAuthScopeKey` changed (e.g., demoted `MEMBER → OPERATOR` or promoted) → delete `session` and return **`409 session_permission_changed`** (UI clears old results and prompts/triggers fresh search under the new role!).
  4. Re-validate `anchorFilterId` before issuing Strategy A+ `GET /item` (§5.2).

### 8.2 Bounded Scan Budget & Empty Post-Filtered Page Continuation
When post-filtering is active (`iattr.length > 0`, `testCaseId` hash-collision check, or unexpected non-leaf filter), a raw upstream page of 100 rows may yield **0** surviving rows (e.g., 100 items that only inherited a launch attribute!).

| Constant | Default | Hard Ceiling | Applies To |
|---|---:|---:|---|
| `PER_UPSTREAM_TIMEOUT_MS` | `10,000 ms` | `10,000 ms` | Every single upstream HTTP request (clamped to remaining search deadline) |
| `TOTAL_SEARCH_DEADLINE_MS` | `12,000 ms` | `12,000 ms` | Entire BFF search request wall-clock (authz → anchor check → Step 1 → Step 2 / Path D loop) |
| `STRATEGY_A_SCAN_PAGE_SIZE` | `pageSize` (or `100` when post-filtering active) | `200` | Each Strategy A+ Step 2 `GET /item` call |
| `MAX_UPSTREAM_ITEM_PAGES_PER_REQUEST` | `5` | `10` | Strategy A+ post-filter refill calls per HTTP request |
| `MAX_ROWS_SCANNED_PER_REQUEST` | `500` | `1,000` | Strategy A+ raw upstream rows examined per HTTP request |
| `PATH_D_MAX_UPSTREAM_CALLS_PER_REQUEST` | `36` | `36` | Path D per-launch `GET /item` calls per HTTP request |
| `PATH_D_MAX_ROWS_SCANNED_PER_REQUEST` | `1,800` | `1,800` | Path D raw upstream rows examined per HTTP request |

**Continuation Rule on Empty Post-Filtered Pages:**
- Strategy A+ loops serially fetching `nextUpstreamPage` while `survivors.length < pageSize` AND `upstreamPagesRemaining` AND `pagesFetchedThisRequest < MAX_UPSTREAM_ITEM_PAGES_PER_REQUEST` AND `rowsScannedThisRequest < MAX_ROWS_SCANNED_PER_REQUEST` AND `remainingDeadlineMs() >= 150`.
- If the loop scans up to the budget and finds **`0` surviving rows** while upstream pages **still remain**: return HTTP `200` with `items: []`, **`hasNext: true`**, a valid **`nextCursor`** advancing past the scanned upstream pages, `pagination.totalAccuracy: 'partial_coverage'` (or `'upper_bound'`), `pagination.scannedRowsOnRequest`, `pagination.postFilteredDroppedOnRequest`, and `coverage.truncationReasons: ['scan_budget_exceeded']` (or `'deadline_exceeded'`). UI renders *"No matches found in the scanned slice — click Continue scanning to check further candidates, or narrow filters."*
- Excess surviving rows beyond `pageSize` (e.g., `100`-row upstream fetch yielded `73` survivors for `pageSize=50`) are stored in `session.bufferedRows` and emitted at the start of the **next** page with zero duplicate upstream fetches!

### 8.3 Total Count Semantics from Page 1 (`pagination.totalAccuracy`)
> **Critical V3 Fix over V2:** V2 only downgraded `totalAccuracy` *after* observing a dropped row on the current page. If a hash collision or inherited launch-attribute false positive sat on Page 2, Page 1 falsely advertised `totalAccuracy: "exact"`! **V3 marks total as `"upper_bound"` or `"unknown"` strictly from Page 1 whenever post-filtering is active and the full candidate set has not been scanned.**

| `totalAccuracy` | `totalElements` | `upperBoundTotalElements` | `totalPages` | Exact Condition |
|---|---|---|---|---|
| **`exact`** | `number` | `null` | `number` | `coveredLaunchCount === candidateLaunchCount`, `truncationReasons === []`, `failedLaunchIds === []`, zero drift, AND **either** (no post-filter active & `0` defensive leaf drops) **or** (post-filter active & entire candidate set scanned to exhaustion, `hasNext === false`). |
| **`exact_within_bounds`** | `number` | `null` | `number` | Same exactness *within the covered launches*, while `coveredLaunchCount < candidateLaunchCount` (capped by `200`, `2,000` horizon, `4,096 B` URL, or Path D `18`-launch cap), zero failed launches & zero scan-budget halt inside the covered subset. |
| **`upper_bound`** | **`null`** | `number` (`rawTotal - cumulativeDropped`) | **`null`** | Post-filter (`iattr`, `testCaseId`, or unexpected defensive leaf drop `>= 1`) is active **AND** `!allCandidatesScanned` (`hasNext === true`), with consistent `rawTotal` known for all covered launches. Returned **starting on Page 1**! |
| **`unknown`** | **`null`** | `null` | **`null`** | Neither exact total nor reliable upper bound is provable (e.g., `rawTotalElements` drifted inconsistently across pages, upstream omitted `page.totalElements`, or an unqueried Path D launch has no `upstreamTotalElements`). |
| **`partial_coverage`** | **`null`** | `null` | **`null`** | One or more covered launches failed (`failedLaunchIds.length > 0`) OR request stopped mid-execution due to `scan_budget_exceeded` / `deadline_exceeded`. |

### 8.4 Cross-Page Consistency, Edge Cases & Return-State Behavior
- **`consistencyStatus` enum:**
  - `'stable'` — Pinned `resolvedLaunchIds` unchanged, `rawTotalElements` matches session baseline (or Page 1), anchor filter ID & conditions verified unchanged.
  - `'drift_detected'` — Upstream `rawTotalElements` changed between pages of the same pinned `resolvedLaunchIds` (e.g., a launch inside the snapshot was deleted or modified/updated mid-browsing, causing SQL `OFFSET` shift!). BFF deduplicates via `seenKeys` (preventing duplicates), downgrades `totalAccuracy` to `'unknown'`, emits warning `result_set_changed_during_paging`, and UI shows a non-blocking banner prompting user to refresh search.
  - `'stale_refresh_required'` — Returned alongside `410 search_session_expired` / `409 anchor_filter_recreated` / `409 session_permission_changed`.
- **Tied sort keys:** Both Strategy A+ (`page.sort=startTime,DESC&page.sort=id,DESC`) and Path D (`(startTimeMs DESC, itemId DESC)`) use primary-key `itemId` as a strict total-order tie-breaker (zero non-deterministic row swaps on identical millisecond `startTime`!).
- **Later-page mismatch discovery:** Even if Page 1 dropped `0` rows (say `testCaseId` collision lives on Page 3), Page 1 already reported `totalAccuracy: 'upper_bound'` (`totalElements: null`, `upperBoundTotalElements: rawTotal`). When Page 3 drops the collision row, `upperBoundTotalElements` tightens smoothly (`rawTotal - cumulativeDropped`) without ever reversing a false `"exact"` promise!
- **Delete / update during browsing:**
  - Newly finishing launches do **NOT** inject rows into an active session because `resolvedLaunchIds` is pinned server-side.
  - If a pinned launch is deleted mid-paging: `rawTotalElements` drops → `consistencyStatus: 'drift_detected'`. (If the clicked row's launch/item is deleted before clicking detail → `404 target_not_found` row-level error.)
  - Mutable defect classification update (`ti001 → pb001`) mid-paging when filtering by `issueType`: changes `rawTotalElements` → `drift_detected`; when not filtering by `issueType`, detail open fetches live defect state on demand.
- **Previous Page Retention & Return State:**
  - Per Handoff L42 & L82, the frontend retains already-fetched pages in an **ephemeral in-memory page cache** (keyed by current `sessionEpoch`, wiped on new search submit, project switch, `401`, or `403 project_forbidden` — NEVER persisted in `localStorage`!).
  - Navigating **Detail → `← Back to search results`** or **Page 3 → Page 2** reuses the already-fetched client page **with zero upstream calls**, restoring submitted filters, unsubmitted draft filters, sort, active page number, scroll position, and keyboard focus on the clicked scenario row!
  - If the server also issues `prevCursor` for an expired/unretained client page, clicking Back after session expiry gracefully offers to re-run from Page 1 (`410 search_session_expired`).

---

## 9. Authorization, Confidentiality & Read-Only Guarantees

### 9.1 Closing the Verified `authScopeKey` Role Gap (`bff/src/auth.ts:107-110`)
**Verified Production Baseline Flaw:**
In [bff/src/auth.ts:27-37](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/auth.ts#L27-L37) and [bff/src/auth.ts:107-110](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/auth.ts#L107-L110):
```typescript
const authScopeKey = createHash('sha256')
  .update(JSON.stringify({ login: user.userId, project, assigned: assignedList }))
  .digest('hex')
  .slice(0, 24);
```
`authScopeKey` **omits** both `user.userRole` (`USER` vs `ADMINISTRATOR`) and `user.assignedProjects[project].projectRole` (`OPERATOR` | `CUSTOMER` | `MEMBER` | `PROJECT_MANAGER`) — even though `RpUserResponse` ([bff/src/rpClient.ts:46-51](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/rpClient.ts#L46-L51)) already parses both fields from `GET /api/users`! If a user is demoted from `MEMBER` to `OPERATOR` (losing `filterId` privileges per `GetTestItemHandlerImpl.java:214-220`), the legacy `authScopeKey` stays **identical**.

**V3 Mandatory Fix (`effectiveAuthScopeKey`):**
1. Extend `AuthorizedProjectContext` (`bff/src/auth.ts:27-37`) with:
   - `userRole: 'USER' | 'ADMINISTRATOR' | string` (normalized uppercase from `user.userRole ?? 'USER'`)
   - `projectRole: 'OPERATOR' | 'CUSTOMER' | 'MEMBER' | 'PROJECT_MANAGER' | null` (from `user.assignedProjects?.[project]?.projectRole ?? null`)
   - `effectiveAuthScopeKey: string` (32-hex-char / 128-bit SHA-256 digest — zero raw token material!):
   ```typescript
   const assignedRoles = assignedList.map((p) => [
     p,
     String(user.assignedProjects?.[p]?.projectRole ?? '').toUpperCase(),
   ]);
   const effectiveAuthScopeKey = createHash('sha256')
     .update(
       JSON.stringify({
         login: user.userId,
         userRole: normalizedUserRole,
         project,
         projectRole: normalizedProjectRole,
         adminSeeAll: Boolean(opts.adminSeeAll),
         assignedRoles,
       }),
     )
     .digest('hex')
     .slice(0, 32);
   ```
2. **Per-Request Authorization Invariant:** Every single request to `/executions/search` (Page 1, continuation `cursor`, Path D fallback), `/executions/facets` (**including cache hits!**), and `/items/:itemId/evidence` runs `authorizeProjectViewer` **FIRST**, forwarding **the caller's own `Authorization: Bearer <token>`** to upstream ReportPortal (zero shared service account or admin token!).
3. **Cache Policy Decision for V3 MVP (Search vs Metadata):**
   - **`/executions/search` cross-request result cache:** **OMITTED in V3 MVP** *(explicitly recommended option in Handoff L86: "或先省去这类缓存")*.
     - *Trade-off:* Eliminates an entire class of stale-data bugs (post-demotion hits, deleted launches/items, updated defect triage, tampered anchor filters) and preserves memory inside `256 MiB`, at the modest cost of executing a fresh query if the same user explicitly hits `Search` twice with identical params. Return-from-detail and prev-page navigation still require **0** upstream calls via client-side in-memory retention!
     - If a cross-request cache is ever re-introduced post-MVP, it **MUST** key on `effectiveAuthScopeKey` + `project` + `normalizedCriteriaHash` + anchor-filter validation hash (and never bypass `authorizeProjectViewer` or anchor re-validation!).
   - **`/executions/facets` & defect-subtype cache:** Short TTL (`60 s` facets, `30 s` subtypes), strictly keyed by `effectiveAuthScopeKey:project:...`, **checked ONLY AFTER `authorizeProjectViewer` passes**, bypassed on `refresh=1`, and evicted immediately for `(viewerLogin, project)` on `403`. *(Note minor baseline improvement: existing `evictAllForViewerProject` at [bff/src/project/service.ts:133-145](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/project/service.ts#L133-L145) drops all viewers' caches for `project` when any one caller hits `403`; indexing keys by `loginHash` restricts eviction cleanly to the affected viewer!)*
4. **Role Demotion, Revocation & Project Switching:**
   - **Demotion (`MEMBER → OPERATOR`):** `effectiveProjectRole` & `effectiveAuthScopeKey` change immediately on next `GET /api/users`. Active `strategy_a_plus` continuation session is deleted → **`409 session_permission_changed`**. Fresh search runs under Path D (`K <= 18`, `operator_filter_id_restricted`).
   - **Revocation (removed from `assignedProjects`):** `authorizeProjectViewer` returns **`403 project_forbidden`**, immediately deleting all server-side `SearchSession`s and cached facet entries for `(viewerLogin, project)`. Frontend calls `abortAllRequests()`, clears search results, closes `EvidenceInspector`, and wipes protected state.
   - **Project Switch:** Frontend `switchProjectSafely()` ([ProjectApp.tsx:243-295](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/project/ProjectApp.tsx#L243-L295)) immediately aborts `searchAbortRef` & `evAbortRef`, clears `response`, `error`, `pageCache`, `inspectorTarget`, and unsubmitted/submitted search state. Server rejects any cursor referencing another project with `410 search_session_expired`.
   - **`ADMIN_SEE_ALL_PROJECTS`:** Remains **`false`** by default ([values.yaml:37](file:///Users/nick/Documents/rp-portfolio-discovery/deploy/helm/rp-portfolio/values.yaml#L37), [bff/src/index.ts:42](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/index.ts#L42)); even `ADMINISTRATOR` tokens fail closed with `403 project_forbidden` on unassigned projects.

### 9.2 HTTP Response Headers
Every response from `/executions/search`, `/executions/facets`, and `/items/:itemId/evidence` (both `200` AND all `4xx`/`5xx` errors!) MUST include:
```http
Cache-Control: private, no-store
Pragma: no-cache
Vary: Authorization
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: same-origin
```
And `401` responses additionally include `WWW-Authenticate: Bearer`; `429` responses additionally include `Retry-After: <seconds>` (default `2`).

### 9.3 Confidentiality, Log Redaction & HTTP `GET` Query-String Mitigation
**Forbidden Everywhere (BFF logs, Prometheus metrics, proxy access logs, error JSON bodies, QA evidence files):**
- Raw `scenarioName`, `testCaseId`, `launchName`, `lattr`/`iattr` attribute keys or values (especially sensitive client/instrument/account identifiers)
- `Authorization` headers, Bearer JWTs, passwords, API keys, raw `cursor` strings
- Execution log message content, stack traces, defect comments, external ticket payloads
- Cross-project project names, launch IDs, or counts

**Verified Current Baseline & Staging Logging Posture:**
| Layer | Verified Current State | Risk / Production Hardening Requirement |
|---|---|---|
| **BFF stdout JSON log** ([bff/src/server.ts:171-180](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/server.ts#L171-L180)) | Logs `path: pathname` (`L175`) — **already excludes `parsed.search`!** | **Mandatory for V3:** Log ONLY structural fields: `ts`, `method`, `path` (template or project slug without query string), `status`, `durationMs`, `project`, `executionMode`, `fallbackReason`, `hasScenarioName`, `scenarioNameLen`, `hasTestCaseId`, `hasLaunchName`, `lattrCount`, `iattrCount`, `statusCount`, `windowDays`, `windowExplicit`, `includeInterrupted`, `page`, `pageSize`, `candidateLaunchCount`, `coveredLaunchCount`, `returnedRows`, `upstreamCalls`, `rowsScanned`, `droppedByPostFilter`, `totalAccuracy`, `consistencyStatus`, `errorCode`, `drainOutcome`. **Never log `req.url`, `parsed.search`, `error.message` echoing user input, or raw `Authorization`.** |
| **Error JSON bodies** | Must not reflect caller-supplied sensitive text. | Example: `"scenarioName must contain at least 2 non-whitespace characters"` — **NOT** `"scenarioName 'X' is too short"`. Never forward raw upstream ReportPortal error text. |
| **Traefik Ingress** (`rp-traefik` v3.7.14, inspected read-only) | `--accesslog` is **NOT enabled** on staging (`--log.level=INFO`). | **HIGH RISK IN PRODUCTION:** Because the endpoint uses `GET` query strings, any reverse proxy (Traefik, NGINX, Envoy, ALB, WAF) with default access logs **WILL log raw query strings** (`?scenarioName=...`). Production deployments enabling Traefik access logs **MUST** drop query strings (`--accesslog.fields.names.RequestPath=drop` or path-scrubbing middleware; in NGINX log `$uri` instead of `$request_uri`!). Document as mandatory deployment gate. |
| **Upstream `reportportal-api`** (`5.15.6`, inspected read-only) | `RP_REQUESTLOGGING=false`, `LOGGING_LEVEL_ORG_HIBERNATE_SQL=info`. | Production deployments MUST keep `RP_REQUESTLOGGING=false`, Hibernate SQL param tracing disabled, and Tomcat `AccessLogValve` excluding `%q` query string if enabled. |
| **PostgreSQL** (`18.6`, `configmap/reportportal-postgresql`, inspected read-only) | `log_statement = 'none'`, `log_min_duration_statement = '-1'`. | Note: if a DBA temporarily enables `log_min_duration_statement` for slow-query profiling, SQL bind literals from `ILIKE` may appear in PG stderr logs — treat DB logs as restricted access. |
| **Browser URL / Storage** | Existing dashboard syncs `shared.q` to hash `?q=`. | Cross-launch search MUST **NEVER** write `scenarioName`, `testCaseId`, `lattr`, `iattr`, `launchName`, or `cursor` to `window.location.hash`, `history.pushState`, `localStorage`, or `sessionStorage`. Keep strictly ephemeral in JS memory. |
| **Prometheus / Metrics** | Zero high-cardinality labels. | Allowed metric labels: `mode`, `status_class`, `error_code`, `fallback_reason`, `drain_outcome`. **Never** attach query text, `project` (if sensitive, hash or omit), `userId`, or `itemId` as metric labels. |

---

## 10. Non-Functional Summary: Zero New Infrastructure
- **Zero** new PostgreSQL indexes or schema migrations.
- **Zero** direct PostgreSQL credentials in `rp-portfolio` pods.
- **Zero** new sidecars, caches (Redis), message queues, or indexing services (OpenSearch).
- **Locale & formatting alignment:** Backend emits RFC 3339 / ISO-8601 UTC timestamps and pure numeric values; frontend formats strictly using existing [prototype/src/i18n/intl.ts:22-26](file:///Users/nick/Documents/rp-portfolio-discovery/prototype/src/i18n/intl.ts#L22-L26) (`en` → **`en-GB`**, `zh-CN` → `zh-CN`, `zh-TW` → `zh-HK` Hong Kong FinTech register). *(No hardcoded `en-US` strings in BFF search messages; machine-readable codes drive localized UI copy!)*
- **Pre-existing bug kept separate:** `BUG-EXT-01` ([bff/src/rpClient.ts:327](file:///Users/nick/Documents/rp-portfolio-discovery/bff/src/rpClient.ts#L327): `GET /launch/mode?filter.eq.mode=DEBUG` returning HTTP `400` `40011`) is pre-existing in `v0.5.7`, bypassed by `mode=search_preview` and `/executions/search`, and tracked independently (not modified here).
