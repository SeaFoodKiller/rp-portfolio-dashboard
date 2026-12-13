# Security & Authorization Review — Find Test Executions

> **Status:** Phase 2 Complete (Source-Verified + Live-Verified on `rp-2607`)  
> **Owner:** Agent B — Senior Backend / Full-stack Engineer  
> **Task Reference:** Section 21 (*Security and Authorization*)  
> **Upstream Repositories Verified:**
> - `reportportal/service-api@5.15.6` (`5a23b218c5919b10717bbceef959804894f5d06e`)
> - `reportportal/commons-dao@5.15.8` (`8f8d4a7989b6fe839d205b3994f24e0057be4029`)
> - Dashboard BFF: `v0.5.7` (`bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69`)

---

## 1. Critical Sandbox Testing Caveat (`nick` Role Promotion)

During pre-discovery setup on `2026-12-05`, the authorized sandbox user `nick` (originally `userRole: USER`, with `PROJECT_MANAGER` on `clearing` & `nick_personal` and `MEMBER` on `risk`, `trading`, & `qi-ui-stress-validation`) was promoted by the repository owner to **`userRole: ADMINISTRATOR`** solely to create the isolated disposable project `qi-fte-poc` (`projectId: 8`).

**Mandatory Security Integrity Rule:**
- In `reportportal/service-api@5.15.6`, `ReportPortalPermissionEvaluator.java:77-80` (`allowAllToAdmin = true` default at `L48`) and `ProjectExtractor.java:74-76, 117-133` (**"dirty hack to allow everything for user with 'admin' authority"**) short-circuit project-assignment and project-role checks for any `ADMINISTRATOR`.
- **Live proof (`BENCH-19`):** `GET /api/v1/superadmin_personal/launch?page.size=1` with `nick`'s token returned **HTTP `200`** directly against ReportPortal even though `superadmin_personal` is **NOT** in `nick`'s `assignedProjects`.
- Therefore, **`nick`'s direct ReportPortal API responses are NEVER treated as proof of non-admin `USER` / `MEMBER` / `OPERATOR` / `CUSTOMER` authorization.**
- Per-role non-admin enforcement below is verified directly from upstream Spring Security `@PreAuthorize` / `BusinessRule.expect(...)` Java source **and** our BFF's fail-closed `ADMIN_SEE_ALL_PROJECTS=false` live test (which returned **HTTP `403`** for `nick` on `superadmin_personal` and `default_personal`!). No extra user accounts were created (outside agent authorization).

---

## 2. CRITICAL Upstream Vulnerability Discovered: Path E Cross-Project Statistics Leak

- **Endpoint:** `GET /api/v1/{projectName}/item/statistics?providerType=filter&filterId={anyLong}`
- **Severity:** **CRITICAL (CWE-639 / CWE-284 — Missing Authorization / Missing Tenant Scoping)**
- **Upstream Root Cause:**
  1. `TestItemController.java:287-298` exposes `@GetMapping("/statistics")` guarded only by `@PreAuthorize(ASSIGNED_TO_PROJECT)`.
  2. `FilterDataProviderImpl.java:62-72` validates that `filterId` parses as a `Long` (`ControllerUtils::safeParseLong`), **discards the parsed ID without loading `UserFilter` or verifying `projectId`**, never invokes `DefaultLaunchFilterProvider`, and executes `testItemRepository.accumulateStatisticsByFilter(filter)`.
  3. `TestItemRepositoryCustomImpl.java:161-180` builds the CTE solely from caller-supplied `@FilterFor(TestItem.class)` query parameters — **with ZERO `launch.project_id = :projectId` predicate!**
- **Live Proof (`sanitized-api-responses/pathE_01..03` & `BENCH-14`):**
  - On **empty** `qi-fte-poc` (`0` launches, `0` filters) with **non-existent** `filterId=999999`: returned **HTTP `200`** with `executions.total = 27,611` (`passed: 23,116`, `failed: 4,466`, `skipped: 29`) **plus custom defect subtype locators** (`si_qe3uv7i7qsmd`, `pb_1iupyg844...`) belonging to other projects!
  - Because `FilterDataProviderImpl.validateProjectRole()` (`L107-111`) only blocks `OPERATOR`, **any non-admin `CUSTOMER`, `MEMBER`, or `PROJECT_MANAGER` assigned to *any single* project (even their own `*_personal` project!) can query aggregate execution & defect statistics across the ENTIRE ReportPortal instance** via Path E!
- **Mandatory Control:** **NEVER call `GET /api/v1/{project}/item/statistics?providerType=filter`** from the BFF or frontend. Do not attempt to "patch around" it with `filter.eq.projectId` in URL params; treat the endpoint as banned until EPAM fixes `FilterDataProviderImpl.accumulateStatistics()` upstream. (Single-launch `providerType=launch&launchId={id}` **does** invoke `launchAccessValidator.validate()` at `LaunchDataProviderHandlerImpl.java:85` and returned accurate `80` items for `L0000`.)

---

## 3. Complete Role & Endpoint Authorization Matrix (`service-api@5.15.6`)

`ProjectRole` enum (`commons-dao@5.15.8`, `ProjectRole.java:25-30`): `OPERATOR(0)` < `CUSTOMER(1)` < `MEMBER(2)` < `PROJECT_MANAGER(3)`.

| Endpoint / Operation | `@PreAuthorize` / Handler Check | `OPERATOR` | `CUSTOMER` | `MEMBER` | `PROJECT_MANAGER` | Unassigned `USER` | Unassigned `ADMIN` (Direct RP) | Unassigned `ADMIN` (via BFF, default `adminSeeAll=false`) |
|---|---|---|---|---|---|---|---|---|
| `GET /api/users` | Authenticated token | `200` | `200` | `200` | `200` | `200` | `200` | `200` |
| `GET /v1/{p}/launch` | `ProjectExtractor.extractProjectDetails` (`LaunchController.java:259`) | `200` | `200` | `200` | `200` | `403` | `200` *(bypass!)* | **`403` (verified live)** |
| `GET /v1/{p}/launch/mode` (`DEBUG`) | `ProjectExtractor` + handler check | Verify* | `200` | `200` | `200` | `403` | `200` | **`403`** |
| `GET /v1/{p}/item?filter.eq.launchId={id}` | `ASSIGNED_TO_PROJECT` + `LaunchAccessValidatorImpl.java:50-66` | `200` (`DEFAULT`), **`403` (`DEBUG`)** | `200` | `200` | `200` | `403` (`403` cross-proj launch) | `200` | **`403`** |
| `GET /v1/{p}/item?filterId={id}` (**Path B**) | `ASSIGNED_TO_PROJECT` + `GetTestItemHandlerImpl.java:214-220` | **`403 ACCESS_DENIED`** | **`200`** | **`200`** | **`200`** | `403` | `200` | **`403`** |
| `GET /v1/{p}/item/v2?providerType=filter` (**Path C**) | `ASSIGNED_TO_PROJECT` + `FilterDataProviderImpl.java:107-111` | **`403 ACCESS_DENIED`** | **`200`** | **`200`** | **`200`** | `403` | `200` | **`403`** |
| `GET /v1/{p}/item/search` (**Path A**) | `ASSIGNED_TO_PROJECT` (`TestItemController.java:107, 537`) | `200` *(incl. DEBUG items!)* | `200` | `200` | `200` | `403` | `200` | **`403`** |
| `GET /v1/{p}/item/statistics?providerType=filter` (**Path E**) | `ASSIGNED_TO_PROJECT` + `FilterDataProviderImpl.java:65` | `403` | **`200` (LEAKS ALL PROJECTS!)** | **`200` (LEAKS ALL PROJECTS!)** | **`200` (LEAKS ALL PROJECTS!)** | `403` | `200` (global) | **BANNED** |
| `GET /v1/{p}/filter` (`POST`/`PUT`/`DELETE`) | `ASSIGNED_TO_PROJECT` (`UserFilterController.java:67`) | **`200`/`201` (no owner check!)** | `200`/`201` | `200`/`201` | `200`/`201` | `403` | `200`/`201` | **N/A (BFF is GET-only)** |
| `GET /v1/{p}/item/{itemId}` | `ASSIGNED_TO_PROJECT` + `LaunchAccessValidatorImpl.java:50-66` | `200` (`DEFAULT`), `403` (`DEBUG`) | `200` | `200` | `200` | `403` | `200` | **`403`** |
| `GET /v1/{p}/item/attribute/keys` & `/values` | `ASSIGNED_TO_PROJECT` (`TestItemController.java:389, 402`) | `200` | `200` | `200` | `200` | `403` | `200` | **`403`** |
| `GET /v1/{p}/launch/attribute/keys` & `/values` | `ProjectExtractor` (`LaunchController.java:294, 306`) | `200` | `200` | `200` | `200` | `403` | `200` | **`403`** |
| **Pre-production validation note:** | \*Live non-admin token verification for `OPERATOR`, `CUSTOMER`, and `MEMBER` is **pending** a dedicated non-admin test account before GA release. | | | | | | | |

**Key subtle security findings:**
1. **`OPERATOR` `DEBUG` exposure via Path A (`TestItemRepository.java:79-180`):** While `LaunchAccessValidatorImpl.java:61-64` explicitly blocks `OPERATOR` from reading `DEBUG` launches directly, Path A (`GET /item/search`) lacks any `l.mode = 'DEFAULT'` predicate and only checks `@PreAuthorize(ASSIGNED_TO_PROJECT)` — another reason **NOT** to use Path A!
2. **Saved Filter ownership absence (`UpdateUserFilterHandlerImpl.java:127-135`, `DeleteUserFilterHandlerImpl.java:51-62`):** In RP `5.15.6`, ANY user assigned to a project can **overwrite or delete ANY other user's Saved Filter** in the same project (there is no `owner == user` check). Under **Strategy A+**, the BFF MUST validate the anchor filter's `conditions` (`number gte 1`, `type === 'Launch'`) before trusting it — so if a member edits the anchor filter to narrow/widen it, the BFF detects condition drift instead of silently returning incomplete results. (Even better: lock or inspect `conditions` on cache refresh.)
3. **BFF `LaunchController` missing class-level `@PreAuthorize`:** `LaunchController.java:98-102` omits class-level `@PreAuthorize(ASSIGNED_TO_PROJECT)`, relying instead on `projectExtractor.extractProjectDetails(user, normalizeId(projectName))` inside each method (`L259, 272, 283, 294, 306, 353`). For non-admins, `extractProjectDetails()` throws `ACCESS_DENIED` (`403`) at `ProjectExtractor.java:79`.
4. **Cross-project `filterId` reuse on Path B:** Verified live (`BENCH-19`): passing `qi-fte-poc`'s `filterId` into `GET /api/v1/clearing/item?filterId=...` returns **HTTP `404`** (`errorCode: 40421`, `USER_FILTER_NOT_FOUND_IN_PROJECT`) because `filterRepository.findByIdAndProjectId(id, projectId)` scopes strictly to `projectId` (`GetTestItemHandlerImpl.java:227`).
5. **Cross-project `launchId` tampering in `filter.in.launchId`:** Because `DefaultLaunchFilterProvider.java:62-63` unconditionally injects `launch.project_id = :projectId` into `launchesTable` and `TestItemRepositoryCustomImpl.java:243-246` performs an `INNER JOIN` on `test_item.launch_id = launches.id`, passing a foreign project's `launchId` in `filter.in.launchId` returns **`0` rows** (cannot escape `projectId`). **Defense-in-depth:** BFF must ALSO validate every `launchId` returned came from `project`'s Step 1 `GET /launch` response and never forward raw caller-supplied `filter.in.launchId` unvalidated.

---

## 4. Verification Checklist (Section 21 Requirements)

| Check | Result | Evidence |
|---|---|---|
| **Project membership re-checked per request** | **PASS** | `authorizeProjectViewer()` (`bff/src/auth.ts:80-123`) calls `GET /api/users` on **every** request; never caches raw Bearer tokens; fails closed (`403`). |
| **Unauthenticated direct requests** | **PASS** | RP `GET /item/search` → `401` (`auth_01_rp_unauth_401.json`); BFF `GET /portfolio/api/projects/clearing/overview` → `401` (`auth_02_bff_unauth_401.json`). |
| **Unassigned project via BFF (even as `ADMINISTRATOR`!)** | **PASS** | `GET /portfolio/api/projects/superadmin_personal/overview` → **`403`** (`auth_03_bff_unassigned_admin_403.json`); `default_personal` → **`403`**. |
| **Non-existent project** | **PASS** | Direct RP → `404` (`auth_04_rp_nonexistent_404.json`); BFF → `403` (fails closed because not in `assignedProjects`). |
| **Viewer & project cache isolation** | **PASS (Design Requirement)** | Any future short-TTL search / attribute-key / anchor-filter metadata cache MUST key on `${auth.authScopeKey}:${project}:${queryHash}` (`authScopeKey = sha256({ login, project, assigned }).slice(0, 24)` — zero raw tokens in cache keys!). Evict immediately on `403`. HTTP responses emit `Cache-Control: private, no-store` and `Vary: Authorization` (`bff/src/server.ts:279`). |
| **Concurrent requests under different identities** | **PASS (Design / Partial Runtime)** | BFF passes each request's own `Authorization: Bearer` header in-memory to `ReportPortalClient` (zero shared service account or admin token!). Live 2-user concurrent runtime test **not executed** (only 1 authorized user `nick` in sandbox; verified in existing `bff/src/__tests__/authz.test.ts` pattern). |
| **No unrestricted admin credential in BFF** | **PASS** | BFF uses caller's own same-origin session Bearer token exclusively (`prototype/src/project/api.ts:169, 195`). |
| **No direct PostgreSQL credentials in BFF** | **PASS** | Proposed contract uses only HTTP REST against fixed-origin `RP_UPSTREAM_URL`. |
| **GET-only BFF boundary preserved** | **PASS (with Strategy A+)** | Pre-creating 1 permanent anchor filter (`qi-all-default-launches`) per project keeps `bff/src/server.ts:182` and `rpClient.ts:203` strictly read-only (`GET`/`HEAD`). |
| **Redirect / SSRF / Token leakage guard** | **PASS** | `rpClient.ts:119-137, 205, 221-223`: fixed startup origin, `SAFE_PROJECT_RE`, `redirect: 'manual'` rejecting `3xx`. |
| **Native deep-link behavior** | **PASS (with caveat)** | Clicking `testItemUrl()` opens ReportPortal UI (`target="_blank" rel="noopener noreferrer"`), where RP enforces its own session login and project ACLs. No tokens embedded in URLs. |
| **Input validation / injection hygiene** | **PASS (Design Requirement)** | Validate `project` against `SAFE_PROJECT_RE`, reject forbidden sorts (`duration|endTime|issueType`), validate positive integers (`page`, `size`, `launchId`), encode all query values with `URLSearchParams`, cap query string length (`<= 200` launch IDs), reject commas inside single `key`/`value` attributes. Upstream `Condition.java:132` escapes `LIKE` literals via `DSL.escape(val, '\\')`. |
| **Zero secrets in discovery artifacts** | **PASS** | Verified via recursive grep across `output/find-test-executions-discovery/engineering/`: zero passwords, zero API keys, zero raw Bearer JWT strings. Note: `b"ui:uiman"` in POC scripts is ReportPortal's public built-in OAuth2 SPA client identifier (identical to public browser UI traffic), never a user secret. |

---

## 5. Required Authorization Controls for Implementation

1. Extend `AuthorizedProjectContext` (`bff/src/auth.ts:27-37`) with `projectRole: 'OPERATOR' | 'CUSTOMER' | 'MEMBER' | 'PROJECT_MANAGER' | null` and `isAdmin: boolean` read from `GET /api/users`.
2. When `projectRole === 'OPERATOR'` and `!isAdmin`: **do not** return a cryptic upstream `403` from Path B; either route automatically to **Strategy C bounded per-launch fan-out** (`K <= 15` `DEFAULT` launches) with explicit disclosure, or return structured `403 { code: 'role_operator_restricted' }`.
3. Never query `GET /item/statistics?providerType=filter` (Path E).
4. Before releasing to production, execute an integration test using **at least 3 real non-admin accounts** (`PROJECT_MANAGER`, `MEMBER`, `OPERATOR`, plus an unassigned `USER` in a different project) verifying zero cross-project leakage and exact `403` handling.
5. Do **not** include the viewer's search query text in production structured access logs if scenario names or `testCaseId`s could contain sensitive client/instrument identifiers (log query length, filter count, latency, `status`, `launchesChecked`, and `totalElements` only).
