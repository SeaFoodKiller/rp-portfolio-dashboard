# Mandatory Handoff 3 — Agent A Review of Engineering Findings (UX Critique)

> **From:** Agent A — Senior Product Designer / UI/UX Specialist  
> **To:** Agent B — Senior Backend / Full-stack Engineer & Lead Agent (Orchestrator)  
> **Gate:** Mandatory Handoff 3 — Cross Review (Task Section 26)  
> **Engineering Inputs Reviewed:**
> - [`joint-review/HANDOFF_2_API_CONSTRAINTS.md`](./HANDOFF_2_API_CONSTRAINTS.md)
> - [`engineering/QUERY_CONTRACT.md`](../engineering/QUERY_CONTRACT.md)
> - [`engineering/PERFORMANCE_BENCHMARK.md`](../engineering/PERFORMANCE_BENCHMARK.md)
> - [`engineering/TECHNICAL_RISK_REGISTER.md`](../engineering/TECHNICAL_RISK_REGISTER.md)
>
> **Revised Design Artifact Aligned to Constraints:** [`design/prototype/index.html`](../design/prototype/index.html) *(pre-constraint Phase 1 baseline preserved untouched at [`design/prototype/index_v1_initial.html`](../design/prototype/index_v1_initial.html))*  
> **Verified Baseline:** `reportportal/service-api@5.15.6` · `commons-dao@5.15.8` · `postgres:18.6` (`1 CPU`, `1 GiB` RAM) · `reportportal-api` (`1 CPU`, `2 GiB` RAM) · Dashboard `v0.5.7` (`bfdc56b`) · Tiers executed: **S (`1,440`)**, **M (`10,080`)**, **L (`43,200`)** on `qi-fte-poc` *(Tier XL `129,600` and Stress `300,000` are **UNEXECUTED**).*  
> **Independent Agent A UX Verdict:** **`CONDITIONAL GO`** *(see §4 for mandatory conditions & explicit `NO-GO` tripwires).*  
> **Date:** 2026-12-05

---

## 0. Executive Summary — Section 26 Questions at a Glance

Do the verified `service-api@5.15.6` technical limitations degrade *Find Test Executions* into an unacceptable user experience? **No — for bounded post-run cross-launch discovery through Tier L (`≤ 43,200` cases), the core value proposition survives intact and still eliminates 60–95% of manual clicks compared to Native ReportPortal.** However, **three engineering constraints create noticeable UX friction or deployment risk** (`MAX_CONCURRENT_SEARCHES = 1` contention during post-batch triage surges, `BENCH-07` `2.71 s` P95 scaling on item attributes, and 1-time PM anchor filter setup + lack of upstream owner check). These prevent an unconditional `GO`.

| # | Section 26 Question | UX Assessment | Headline Evidence |
|---|---|---|---|
| **Q1** | Still faster than Native ReportPortal? | **Yes — decisively** *(for multi-launch post-run discovery)* | `UX-03` (18 instruments): **3–4 clicks / `151.4 ms` P95 (A+)** vs `~54–72+` manual clicks; Native `/item/search` (Path A) proved broken (`size=10`, prefix-only, drops `name` with `compositeAttribute`). |
| **Q2** | Are filter prerequisites too complicated? | **Manageable, with 1 real admin vulnerability** | Strategy A+ needs **1 permanent PM filter** (`qi-all-default-launches`, `number gte 1`) — zero per-query filters. Zero-filter projects & `OPERATOR` degrade smoothly to `K ≤ 18` launches. Vulnerability: **upstream lacks owner check (`R-06`)**, enabling any member to alter/delete the anchor filter (`409`). |
| **Q3** | Must users understand backend implementation details? | **Mostly shielded — 3 unavoidable bumps remain** | 8 of 11 upstream quirks translate cleanly into plain product copy. **3 surface as visible rule differences:** exact-only `testCaseId` (`QRY-02`), max-1 multi-value `OR` Launch attribute (`R-13`), and completed `DEFAULT` launches only (`LFLT-04`). |
| **Q4** | Is the query interaction sufficiently responsive? | **Fast solo; fragile under concurrent EOD surges** | Typical Tier L warm P95 is **`35.8–404.1 ms`** (excellent). **Two yellow flags:** `BENCH-07` (`iattr` `HAVING`) jumps to **`2,710.7 ms` P95** at Tier L (`180` launches), and `c=1` semaphore (`R-02`, protecting 1-CPU DB ingestion) risks **`429 search_busy`** bursts when teams triage simultaneously. `XL`/`Stress` are **unexecuted**. |
| **Q5** | Does the feature remain lightweight? | **Yes — conditional disclosure preserved chrome budget** | Always-visible v2 additions inside modal = **1 quiet header pill** + locked `Exact match` pill. Heavy disclosures (`S11a/b/c`, `S12`, `S13`, `S17`, `S18`, `BENCH-07`) appear **only when triggered**. Zero fifth workspace, zero rollups, zero dynamic facet counts. |

---

## 1. Detailed Critique of the Five Section 26 Questions

### Q1. Is the discovery utility still faster than using Native ReportPortal?

**Verdict: YES — materially faster on every core multi-launch journey (`UX-01..06`), even after adding all Handoff 2 constraints.**

Agent B's empirical testing actually *strengthened* the comparative case against Native ReportPortal's built-in Test Case Search (Path A, `GET /item/search`): before Phase 2, Path A looked like a plausible lightweight competitor; Phase 2 proved it caps results at **`10` rows/page** (max offset `300`), only does **prefix match (`>= 3` chars)**, returns **no `totalElements`**, leaks `DEBUG`/`IN_PROGRESS` rows, and **silently drops the `name` filter whenever `compositeAttribute` is passed**.

| Journey | Proposed *Find Test Executions* (v2 Constrained) | Native RP Launch Filters | Native RP Test Case Search (Path A) | Existing Project Dashboard (`v0.5.7`) | Manual Launch-by-Launch |
|---|---|---|---|---|---|
| **`UX-01`** Known scenario name *(unknown launch)* | **3 interactions**, **0 app exits**<br>`35.8–100.5 ms` (`eq`) / `366.0 ms` (`cnt` EN) / `222.8 ms` (`cnt` CJK) Tier L P95 | **6–9+ interactions**, **1 app exit**<br>Cannot filter leaf name directly in Launches list without entering filter-items view | **4–6 interactions**, **1 app exit**<br>Prefix-only (`>= 3` chars); fails on mid-string substrings like `margin` | **10–25+ interactions**<br>Guess Scope → Timeline → pick Launch → `/` local filter → repeat | **15–60+ interactions**<br>Open Launch → expand Suite → search → Back → repeat |
| **`UX-02`** Unknown launch (`env:sit` + `14d` + `FAILED`) | **4–5 interactions**, **0 app exits**<br>`239.7 ms` (`BENCH-06` A+) / `350.2 ms` (`BENCH-05`) Tier L P95 | **6–8 interactions**, **1 app exit**<br>Must assemble launch filter, open cross-launch items, filter `FAILED` | **Broken / unsupported**<br>Silently drops `name` when `compositeAttribute` is combined | **12–30+ interactions**<br>Scoped to 1 Launch at a time across separate Streams | **20–60+ interactions**<br>Filter Launches → open each `sit` Launch → filter `FAILED` |
| **`UX-03`** Same scenario across **18 Instrument Types** | **3–4 interactions**, **1 unified table**, **0 app exits**<br>**`151.4 ms`** P95 (A+) · **`482.7 ms`** (Path D `c=1` fallback, `384.9 ms` `BENCH-20`) | **7–10+ interactions**, **1 app exit**<br>Requires creating/editing a Saved Filter + entering `All items` view | **Truncated at 10 rows**<br>Forces 2 pages for 18 instruments, no `totalElements`, no separate Launch attr chips | **~54+ interactions**<br>18 Scope/Launch switches × 3 clicks; loses prior Launch context on each switch | **~72+ interactions**<br>18 Launches opened sequentially or across 18 browser tabs |
| **`UX-04`** Failed items in a cycle (`cycle_id` + `ti001`) | **4–5 interactions**, **0 temp filters**, **0 app exits**<br>**`103.9 ms`** P95 (`BENCH-08` A+) + **`195.1 ms`** (`issueType`), auto-pairs `FAILED` (no auto-TI `SKIPPED` noise!) | **6–8 interactions**, **1 app exit**<br>Leaves a **persistent Saved Filter** per cycle cluttering project Filters tab; `ti001` leaks `SKIPPED` auto-TI rows unless user remembers to add `status=FAILED` | **Unsupported**<br>Cannot independently filter parent Launch `cycle_id` | **Unsupported**<br>Single Launch / compare pair only | **~60–90+ interactions**<br>Filter Launches by `cycle_id` → inspect 20–30 runs individually |
| **`UX-05 + UX-06`** Inspect **3 failures** & return to list | **6 interactions**, **0 lost query/page**, preserves anchor/lifecycle/baseline diff | **12+ interactions**, relies on browser tabs/Back; loses Quality Intelligence lifecycle & Cohort Strip | **9+ interactions**, opens native RP log without lifecycle/baseline context | N/A cross-launch | **18+ interactions** across tabs |
| **Control: Known Launch** *(already viewing launch)* | **Bypassed intentionally** | Slower | Slower | **1–2 interactions** (`/` → instant local filter in `#pj-global-search` — **fastest, untouched!**) | Slower |

**Honest cases where Native ReportPortal still wins (and v2 routes there via `Open in RP ↗`):**
- Discovering executions across **multiple `DEBUG` or currently `IN_PROGRESS` launches** (only single-launch direct `#launchId` works in v2 via Path D, `27.7 ms` P95).
- **Sorting by execution duration** across launches (`PAG-03`: HTTP `500` in Path B; native launch drill-down or future upstream fix required).
- **Partial / substring `testCaseId` browsing** (`QRY-02`: HTTP `400` in Path B).
- **Bulk defect triage**, editing attributes, managing persistent shared Saved Filters, or scanning **> 200 launches** at once.

**Time-to-locate delta (realistic human + API budget on `UX-03`, 18 instruments):**
- *Find Test Executions* (Strategy A+): `~8–12 s` end-to-end (`~1.5 s` open modal → `~4 s` type/paste scenario name or exact ID → `0.15 s` API response → `~3 s` scan 18 rows with `instrument_type` chips + click `Inspect execution`). Even under 0-filter Path D fallback (`0.48 s`), total stays `~9–13 s`.
- *Manual / Existing Dashboard*: `~90–240 s` switching across 18 Launches (5–13 s per Launch load + local filter + mental comparison).
- **Net reduction:** **~8–20× faster** end-to-end on the exact clearing-scale problem statement that motivated this discovery, *without* slowing down known-launch triage by a single millisecond.

---

### Q2. Are filter prerequisites too complicated?

**Verdict: NO for daily testers (zero per-query filters!), CONDITIONAL for project admins & governance (`R-06`, `R-07`, `R-08`).**

Agent B's **Strategy A+** (`1` permanent project-level anchor Saved Filter named `qi-all-default-launches` with condition `number gte 1`) is a major UX win over per-query temporary filters (Strategy B). Testers **never** name, save, share, or clean up filters, and the ReportPortal project Filters tab gains **at most 1 static entry** instead of dozens of orphan `poc-fte-*` filters plus colon-truncation corruption (`pf.note:foo:bar:baz → pf.note:foo`, `R-19`).

However, from a UX & operations standpoint, **three prerequisite subtleties deserve scrutiny:**

1. **Zero-configuration projects (`UX-08`) still work — up to `K ≤ 18` launches:**  
   Requiring a PM to manually create a filter before *any* search works would feel broken for newly onboarded or Observed-Mode projects (`nick_personal`). Pairing Strategy A+ with automatic **Strategy C fallback (`K ≤ 18` recent matching launches)** solves this cleanly: a single 18-instrument daily batch fits inside `K = 18` *with zero setup*! When `> 18` launches match, State `S11b` explains the `18`-launch quick-scope cap calmly and displays the **exact 1-time PM recipe** (`qi-all-default-launches`, `Launch number >= 1`) to unlock `200` launches.
   - *Design critique:* **`18` is an asymmetric number** to casual users (it derives cleanly from the 18-instrument benchmark and sequential fan-out budget, `~385–483 ms` P95 at Tier L), so it **must** appear explicitly in the pill (`Quick scope · up to 18 launches`) rather than silently truncating at `18`. Done in v2.

2. **Real operational fragility — `R-06` (`409 anchor_filter_modified`):**  
   ReportPortal `5.15.6` has **no owner check** on `PUT /filter/{id}` or `DELETE /filter/{id}` (`UpdateUserFilterHandlerImpl.java:127-135`, `DeleteUserFilterHandlerImpl.java:51-62`). Any assigned project member browsing ReportPortal's Filters tab can accidentally edit `qi-all-default-launches` (e.g., adding `env:prod` to explore data) or delete it during "filter cleanup".  
   - *Engineering did the right thing* by verifying `type === 'Launch'` and `conditions === [{ number gte 1 }]` on every 60s cache refresh instead of silently returning incomplete results.
   - *UX critique & recommendation:* Showing a dead-end `409` error card blocks *all* testers on the project until a PM restores the filter! In v2 (`S18`), we therefore pair the `409` notice with a **one-click `"Continue with quick scope (≤ 18 launches)"` fallback button** (`strategy: 'path_d'`) so urgent EOD triage is never hard-blocked by someone else's accidental filter edit. (Naming the filter descriptively — e.g., with a description *"Managed read-only anchor used by Quality Intelligence cross-launch search — do not edit"* — also cuts accidental edits dramatically.)

3. **Role prerequisite asymmetry (`R-07`, `R-08`):**  
   - `OPERATOR` cannot execute `filterId` queries (`403 ACCESS_DENIED`). Auto-routing `OPERATOR` directly into `K ≤ 18` Path D fallback (rather than showing a scary red `403` upfront) keeps basic discovery usable, showing State `S10b` only when strict Strategy A+ or `> 18` coverage is requested.
   - **Open pre-GA UX risk (`R-07`):** Because `nick` was promoted to `ADMINISTRATOR` during POC benchmarking, `MEMBER`, `CUSTOMER`, `PROJECT_MANAGER`, and `OPERATOR` flows are **source-verified only** — not yet live-verified with real tokens. A surprise `403` for `MEMBER` in live testing would immediately break everyday QA access.

---

### Q3. Does the user need to understand backend implementation details?

**Verdict: NO for 8 of 11 upstream quirks (successfully hidden by BFF + plain copy); YES-LITE for 3 unavoidable rule constraints that leak slightly into the user's mental model.**

#### 3.1 Jargon-to-Product Translation Audit (v2 `index.html`)

| Upstream Plumbing / Quirk | Risk ID | Raw Engineering Reality (BANNED in UI) | Plain Product Translation in v2 UI (`en` / `zh-HK`) | Fully Hidden? |
|---|---|---|---|---|
| Strategy A+ 2-step + `filterId` | — | `GET /launch` + `GET /item?filterId={anchorId}&filter.in.launchId=...` | Never mentioned. User just sees `14d` window & `Searched 18 / 18 launches`. | **Yes** |
| Strategy C Path D fan-out | — | Bounded per-launch `GET /item?filter.eq.launchId=X` (`K ≤ 18`) | `Quick scope · up to 18 launches` (`快速範圍 · 最多 18 次運行`) + optional PM setup note. | **Yes** |
| `launchesLimit = 2,000` horizon | `R-11` | `DefaultLaunchFilterProvider` silently masks rank `> launchesLimit` | `S11c`: `"Launches outside the latest 2,000 project launches weren't scanned"` (`超過最近 2,000 次運行範圍`). | **Yes** |
| Empty `SUITE`/`TEST` leak | `R-15` | Requires `filter.eq.statistics$executions$total=1` | Invisible — BFF injects automatically (`100.00%` exact leaves). | **Yes** |
| Missing `hasRetries` boolean | `R-15` | Derived from `retries.length > 0` | Invisible — row shows `2 att. · Σ5.5s` (`2 次 · Σ5.5s`). | **Yes** |
| 32-bit `testCaseId` hash collision | `R-09` | `String::hashCode` (`TC-COL-FB` collides with `TC-COL-Ea`) | Wrong row **never shown** (BFF strips it). Only if multi-page drop happens, show `S12` (`Exact total unavailable` / `More available`). | **Yes** |
| Inherited launch attr leak on item query | `R-10` | `FilterTarget.java:793-819` unions `LAUNCH_ATTRIBUTE` + `ITEM_ATTRIBUTE` | Inherited rows **never shown** (BFF strips them). Brief plain note: *"Item attributes are checked against each test item's own tags"*. | **Mostly** *(minor `S12` total change on multi-page overlap)* |
| Auto-TI (`ti001`) on `SKIPPED` rows | `R-14` | `PD-DI-05`: `filter.in.issueType=ti001` returns `FAILED` + `SKIPPED` | Defect filter **auto-pairs `FAILED`**; defect badge suppressed on `SKIPPED` rows. Plain helper note in Advanced Filters. | **Yes** |
| `Path E` banned cross-project leak | `R-01` | `GET /item/statistics?providerType=filter` leaked `70,821` global rows | Never shown; status/defect pickers simply omit counts (`"No dynamic facet counts"`). | **Yes** |
| Prohibited sorts (`500` GROUP BY) | `R-16` | `duration`, `endTime`, `issueType` trigger SQL `GROUP BY` error | Simply absent from Sort dropdown (`Newest`, `Oldest`, `Name A–Z / Z–A`, `Status`). No scary mention of SQL. | **Mostly** *(power users may notice absence of `Duration` sort)* |
| `409` / `429` structured errors | `R-02`, `R-06` | `c=1` semaphore / `UpdateUserFilterHandlerImpl` no owner check | Calm amber notices: `"Search service is briefly busy — retry in 2s"` / `"Project search filter was changed — use quick scope (≤18) or notify PM"`. | **Yes** |

#### 3.2 Three Unavoidable Mental-Model Bumps (Candid Critique)

No amount of copywriting completely erases these three constraints — reviewers should judge them with eyes open:

1. **Test Case ID is `Exact match` only (`QRY-02`):** Switching the query field from `Scenario name` (supports substring `contains`) to `Test Case ID` locks the match mode to `Exact match`. Testers who remember only a prefix like `TC-SET-` cannot wildcard-search by ID. *Severity: Low–Medium* (testers typically copy-paste exact IDs from Jira/PRs, and inline `Exact match` badge + zero-result hint explains this immediately).
2. **At most 1 multi-value `OR` Launch attribute (`R-13`):** Users can pick `env: sit OR uat` + `cycle_id: 20261204-001` (`AND`), **but** cannot simultaneously pick `env: sit OR uat` **AND** `instrument_type: BOND OR EQUITY` natively without hitting `S13`. *Severity: Medium* — **see our engineering follow-up in §3:** because Step 1 `GET /launch` already fetches the launch metadata within the `14d–90d` time window, a future enhancement could filter the 2nd `OR` key **in BFF memory** over a bounded Step 1 launch list, removing this quirky UX rule cleanly without a second RP write! For MVP, enforcing single-OR + clear `S13` feedback is honest and safe.
3. **Completed `DEFAULT` launches only in multi-launch search (`LFLT-04`):** A tester watching a *currently running* CI batch or a personal `DEBUG` run who searches by scenario name across `14d` will **not** see it in multi-launch results. Without the persistent `Completed DEFAULT launches only` pill and direct `Launch ID` shortcut (`#4198`), a tester could falsely conclude *"my test hasn't run"*. *Severity: Medium* — tolerable **because** we disclose it visibly in the modal header AND preserve 1-launch lookup via `Launch ID` (`27.7 ms` P95).

*(Minor fourth quirk: literal commas `,` are disallowed inside single attribute values (`QRY-06`). Rarely hit in structured CI tags like `env:sit` or `pf.ref:batch:2026:01`; colons `:`, CJK, `%`, and `_` all work cleanly!)*

---

### Q4. Is the query interaction sufficiently responsive?

**Verdict: CONDITIONAL — sub-400 ms snappy for single users through Tier L, but carries real tail-latency (`BENCH-07`) and team-concurrency (`c=1`) caveats.**

#### 4.1 Explicit Submission vs Search-as-You-Type
Explicit submission (`Search` button / `Enter`) is **100% the right interaction pattern** here — not a painful compromise. It visually reinforces the semantic boundary against instant local filtering in `#pj-global-search` (`/`), avoids accidental firing while building multi-filter criteria (`UX-02`, `UX-04`), eliminates thrashing requests mid-typing, and directly enforces `R-02` ingestion protection. The dirty-state indicator (`● Filters changed — click Search to apply`) prevents testers from misreading stale results after tweaking a dropdown.

#### 4.2 Measured Latency Calibration (Tier M `10K` & Tier L `43K` Warm P95)

| Query Archetype | Benchmark | Tier M P95 | Tier L P95 | Perceived UX Feel |
|---|---|---:|---:|---|
| Exact unique name | `BENCH-02` | `23.6 ms` | **`35.8 ms`** | Instantaneous (`< 100 ms`) |
| Single-launch direct `launchId` | Path D (`LFLT-05`) | — | **`27.7 ms`** | Instantaneous |
| Zero-result lookup | `BENCH-10` | `40.2 ms` | **`92.9 ms`** | Instantaneous |
| `cycle_id` + `instrument_type` (A+) | `BENCH-08` | `174.2 ms` | **`103.9 ms`** | Instantaneous / crisp |
| 18-instrument cross-launch (A+) | `UX-03` (`k=18`) | — | **`151.4 ms`** | Crisp (`< 0.3 s`) |
| Page 2 flip | `BENCH-09` | `82.7 ms` | **`228.7 ms`** | Crisp (`< 0.3 s`) |
| `env:sit` + substring name (A+) | `BENCH-06` | `215.2 ms` | **`239.7 ms`** | Crisp (`< 0.3 s`) |
| Substring name (CJK / EN) | `BENCH-03` | `67.7–107.8 ms` | **`222.8–366.0 ms`** | Snappy (`< 0.5 s`) |
| Exact `testCaseId` + name+`FAILED` | `BENCH-04/05` | `63.7–158.3 ms` | **`348.4–350.2 ms`** | Snappy (`< 0.5 s`) |
| Full broad leaf page (`+stat=1`) | `BENCH-01` | `113.7 ms` | **`404.1 ms`** | Snappy (`< 0.5 s`) |
| 0-filter fallback (18L sequential) | `BENCH-20` / `UX-03` D `c=1` | `422.5 ms` | **`384.9–482.7 ms`** | Acceptable (`~0.5 s`) |
| **`env:sit` (180L) + Item attr (`HAVING`)** | **`BENCH-07` (A+)** | **`845.9 ms`** | **`2,710.7 ms`** | **Noticeably slow — triggers `2.0 s` `S06` cue!** |

*(Plus `~20–50 ms` BFF hop & client render overhead in production.)*

#### 4.3 Three Genuine Responsiveness Risks (Honest Flagging)

1. **`BENCH-07` super-linear `HAVING array_agg` scaling (`R-03`):**  
   Jumping from `117.6 ms` (S, `6` `sit` launches) → `845.9 ms` (M, `42` launches) → **`2,710.7 ms` (L, `180` launches)** — already tripping our `2.0 s` slow-query cue at Tier L on `80`-case launches! Both dedicated Saved Filter (`2,584.0 ms`) and Strategy A+ (`2,710.7 ms`) hit the same wall (within `4.9%`). If a real project has **dense launches** (`500–2,000` cases/launch, e.g., `qi-ui-stress-validation` has `560` failed items in `#4281` alone), combining `env:sit` + an item attribute across `180` launches **could breach `8–12 s` timeouts**. Our v2 UI surfaces a proactive amber tip inside the Item zone (`≤ 100 launches recommended`) *before* users wait `2.7 s+`.

2. **Team-triage UX impact of `MAX_CONCURRENT_SEARCHES = 1` (`R-02`):**  
   On the sandbox's `1 CPU` PostgreSQL container, `P5` proved why `c=1` is mandatory (`6.40%` ingestion drop at `c=1` vs **`27.15%` at `c=2`** and **`92.36%` at `c=5`**). Let's translate that into **real QA team behavior during an EOD clearing batch failure**:
   - *Normal steady state (`1–3` testers issuing `250 ms` name searches):* `c=1` with queue depth `3` drains `4 req/s` smoothly; brief `0.2–0.6 s` queuing feels completely invisible.
   - *Heavy surge (`6–10` testers simultaneously opening a failure alert, one running a `2.7 s` `BENCH-07` query):* The single slot is held for `2.7 s`; testers `#2–#4` wait `2.7–8.1 s` in queue; tester **`#5+` immediately receives `429 search_busy` (`Retry-After: 2`)**! If they manually re-click every `2 s`, it feels mildly bumpy (though far better than stalling CI/CD ingestion by `27–92%`!).
   - *UX Conclusion:* `c=1` is **acceptable for single-CPU sandboxes and small teams (`≤ 5–8` concurrent QA engineers)** **provided** `429` disables the Retry button for the `Retry-After` countdown (preventing thundering-herd retries — implemented in v2 `index.html`!). For larger production QA teams (`10–30+` concurrent triagers), **production deployment MUST size PostgreSQL with `≥ 2–4` vCPUs and re-run a `60 s+` ingestion soak test** to validate safely raising the semaphore (`c=2..3`).

3. **Unverified scale above Tier L (`R-05`) & missing upstream SQL timeout (`R-04`):**  
   - **Tier XL (`1,620`L / `129,600` cases) and Stress (`3,000`L / `300,000` cases) were NOT executed.** We must NOT tell users or leadership that `130K–300K` projects will perform like Tier L.
   - When a user clicks `Cancel search` (`UX-07`), the UI recovers instantaneously (`AbortController` + `searchSeq`), **but** upstream `TestItemRepositoryCustomImpl.java:226-258` lacks a SQL `@QueryHint` timeout (`R-04`), meaning a cancelled heavy `BENCH-07` query can still occupy PostgreSQL CPU briefly behind the scenes (and hold or contend with the next search unless DB `statement_timeout` is configured).

---

### Q5. Does the feature remain lightweight after adding all honesty disclosures?

**Verdict: YES — because progressive & conditional disclosure kept the default canvas calm and uncluttered.**

A real risk of Phase 3 was **"disclaimer bloat"** — burying a simple locator dialog under walls of engineering caveat text. Comparing **v1 (`index_v1_initial.html`)** against **v2 (`index.html`)** visually (verified across 4 screenshots at `1440×900` and `1024×900`):

| Disclosure / Constraint Element | Always Visible on Default Open? | Visual Weight | Verdict |
|---|---|---|---|
| Entry point (`#pj-global-search` trailing `23×21px` split button) | **Yes** *(reuses existing search input!)* | Minimal (`0px` extra toolbar clutter; preserves `126px` slack at `1024×900`) | **Clean** |
| `Completed DEFAULT launches only` header pill | **Yes** *(inside modal header)* | Subtle neutral bordered chip (`10.5px`) beside governance badge | **Clean & essential** |
| `Exact match` pill on `Test Case ID` | **Only when `Test Case ID` mode picked** | 1 inline pill inside search box | **Clean** |
| `Quick scope · up to 18 launches` pill + `S11b` banner | **Only on 0-filter projects or `OPERATOR` role** | Calm amber strip + concise 1-line PM hint | **Clean** |
| `Include INTERRUPTED` toggle + Launch/Item caps help | **Only when Advanced Filters expanded** | Single checkbox + muted `10.8px` helper line | **Clean** |
| `BENCH-07` `2.7 s` P95 advisory box | **Only when Advanced Filters open AND `iattr` active** | 2-line subtle amber callout inside Item zone | **Clean** |
| `S11a` (`200`-cap), `S11c` (`>2,000` horizon), `S12` (null total) | **Only when query actually hits bound/post-filter** | Single compact status banner above table | **Clean** |
| `S13` (2nd OR key / comma), `S17` (`429`), `S18` (`409`) | **Only on error/validation event** | Inline banner or calm state card | **Clean** |
| `Duplicate on this page` & `2 att. · Σ5.5s` | **Only on rows that actually duplicate / retry** | Muted inline tags (`tabular-nums`) | **Clean** |
| 3-tier row action (`Inspect execution` vs `Open evidence` vs `Open in RP ↗`) | **Per row** *(same 1 primary button + `RP ↗` footprint!)* | Zero extra columns or layout expansion | **Clean** |

**Product Contract Hygiene Check (v2 `index.html`):**
- Fifth permanent workspace or nav tab? **None** (strictly 4 tabs: `Overview`, `Failures`, `Compare`, `Stability & Timing`).
- Logical launches / synthetic cycles / cycle-level pass-rate KPIs / charts? **None** (`totalElements` shown strictly as locator result count).
- User-configurable table columns or saved-search management UI? **None.**
- Dynamic cross-launch status/defect facet counts (`Path E`)? **None.**
- Hardcoded clearing-specific generic labels? **None** (`instrument_type`, `cycle_id`, `clearing` appear strictly as discovered project sample data alongside unconfigured `nick_personal`).
- Removed controls cleanly eliminated? **Yes** — zero disabled/ghosted `Sort by duration`, `testCaseId contains`, `Include DEBUG`, or `Include IN_PROGRESS` checkboxes cluttering the modal.
- Viewport fit check (`proto_v2_dark_zhTW_1440.png` with Advanced Filters + `BENCH-07` warning + dirty chip + `S11a` banner ALL open simultaneously): modal `792px`, `.fte-adv-panel` `376px` (`0px` inner clip), results scroll `157px` (visible rows), footer `42px` (`100%` inside modal), **`0px` horizontal overflow at both `1440×900` and `1024×900`**.

---

## 2. Summary Impact Matrix — v1 Ideal Design vs v2 Verified Constraints

| v1 Phase 1 Assumption | Handoff 2 Reality | v2 Action Taken | UX Impact Rating |
|---|---|---|---|
| `Sort by duration` | HTTP `500` `GROUP BY` bug (`R-16`) | Removed (`startTime`, `name`, `status` kept) | Low *(power-user nice-to-have)* |
| `testCaseId` `contains` option | HTTP `400` (`40011`, `QRY-02`) | Locked to `Exact match` + hash post-filter (`R-09`) | Low–Medium *(exact copy-paste still works)* |
| Multi-launch `Include DEBUG` / `IN_PROGRESS` | Hardcoded excluded (`LFLT-04`) | Removed multi-launch toggles; kept header disclosure + direct `launchId` (`27.7 ms`) | **Medium** *(disclosed prominently)* |
| Arbitrary multi-value `OR` Launch attrs | Silent drop of 2nd `filter.any` (`R-13`) | Capped at **1** multi-value `OR` key + `S13` error | **Medium** *(see §3 quick-win proposal)* |
| Literal `,` inside attr values | Hardcoded `VALUES_SEPARATOR` (`QRY-06`) | Inline validation error on `,`; `:` / CJK / `%` / `_` allowed | Low |
| Defect `ti001` filter standalone | Leaks `SKIPPED` auto-TI rows (`R-14`) | Auto-pair `status=FAILED` + suppress badge on `SKIPPED` | **Positive UX improvement!** |
| Pure item-only `iattr` SQL | Leaks inherited launch attrs (`R-10`) | BFF post-verify + `S12` null total only on multi-page drop | Low *(accurate rows preserved)* |
| 0-filter unconfigured projects (`UX-08`) | No anchor filter | Auto **Strategy C (`K ≤ 18` launches)** + `S11b` PM recipe | Low–Medium *(covers 18-inst daily run)* |
| `OPERATOR` role on `filterId` | HTTP `403 ACCESS_DENIED` (`R-08`) | Auto **Strategy C (`K ≤ 18`)** or structured `S10b` | Low–Medium |
| Unbounded concurrent searches | `c=2` degrades ingestion `27.15%` (`R-02`) | `MAX_CONCURRENT_SEARCHES = 1` + `429 search_busy` countdown | **Medium–High on busy EOD surges** |
| Anchor filter integrity | No upstream owner check (`R-06`) | 60s validation + `409` + 1-click `K ≤ 18` fallback | Low–Medium *(requires PM doc)* |
| Out-of-window (`>400th`) / excluded navigation | Silent `anchorRun` fallback (`R-17`) | 3-tier `navigation.kind` + read-only `EvidenceInspector` | **Positive UX improvement!** |
| Dynamic facet counts | `Path E` cross-project leak (`R-01`) | Omitted completely | Low *(never depended on them)* |

---

## 3. Constructive Engineering Follow-Ups Recommended to Agent B / Implementation Spec

Before implementation begins, Agent A proposes **5 small, high-leverage refinements** to the BFF/frontend contract (`QUERY_CONTRACT.md` / `INTEGRATION_FEASIBILITY.md`):

1. **Expose a `fallbackStrategy: 'path_d'` query parameter (or automatic opt-in) on `409 anchor_filter_modified` (`R-06`):**  
   Allows the v2 `S18` button (`"Continue with quick scope (≤ 18 launches)"`) to immediately restore search functionality for testers while waiting for a PM to repair `qi-all-default-launches`.
2. **Consider BFF-side evaluation for a 2nd multi-value `OR` Launch attribute (Phase 2 / post-MVP quick win for `R-13`):**  
   Step 1 `GET /launch` already fetches parent launch attributes in `1–2` pages for typical `14d` windows. When `totalMatchingLaunches` (pre-OR) is small (`≤ 400`), applying the 2nd `OR` key in BFF memory avoids RP's `FilterCriteriaResolver` bug with **zero extra write mutations** and eliminates our quirkiest Advanced Filter rule (`S13`). *(Keep `S13` guardrail for MVP scope simplicity if preferred.)*
3. **Commit atomic `handleNavigateToExecution()` + fix `rpLinks.ts` `DEBUG` path (`userdebug/all`) together (`NAV-01`, `NAV-04`):**  
   Without atomic state transition (`ProjectApp.tsx:1002`), switching `scopeId` from search results resets `anchorLaunchId` silently and breaks `UX-05`. Also confirm `failScope: 'all'` is passed whenever navigating to a `PASSED`/`SKIPPED` item in the Failures workspace (`state.ts:112`).
4. **Add `Retry-After` telemetry & client-side jitter (`+0–400 ms`) on `429 search_busy` (`R-02`):**  
   Track `429` frequency in BFF structured logs so operators know *empirically* when a team outgrows `c=1` on a 1-CPU DB. Adding tiny jitter or disabling auto-retry (explicit user re-click only, as built in v2) avoids synchronized retry spikes.
5. **Provision clear anchor-filter metadata + naming convention:**  
   Recommend populating the Saved Filter's `description` field with:  
   `"Managed anchor used by Quality Intelligence cross-launch execution search (condition: launch number >= 1). Do not edit or delete."`  
   This reduces accidental edits under `R-06` at zero engineering cost.

---

## 4. Independent Agent A UX Verdict: **`CONDITIONAL GO`**

### Why `CONDITIONAL GO` (and NOT `NO-GO`, and NOT unconditional `GO`)
- **Why NOT `NO-GO`:** On real multi-launch QA workflows (`UX-01..06`, exemplified by 18-instrument cross-product debugging and daily batch triage), the constrained v2 design delivers **`8–20×` faster time-to-locate**, **`100.00%` physical identity integrity**, **zero per-query filter pollution**, **zero harm to instant `/` local filtering**, and **clean diagnostic handoff** into `EvidenceInspector` & Project Dashboard — whereas Native ReportPortal's `/item/search` fails (`size=10`, prefix-only, drops `name` with `compositeAttribute`).
- **Why NOT unconditional `GO`:** Three real-world conditions (`c=1` ingestion concurrency during busy team triage, unexecuted `XL`/`Stress` + dense-launch `BENCH-07` latency, and unverified live non-admin RBAC) have not yet been validated under target production sizing.

### Six Mandatory Conditions for `GO` to Implementation
1. **PM Anchor Filter Runbook & Fallback (`R-06`, `UX-08`):** Ship clear 1-step project onboarding guidance for creating `qi-all-default-launches` (`number gte 1`) *with* automatic `K ≤ 18` Strategy C fallback enabled for zero-filter projects, `OPERATOR` users, and `409` recovery.
2. **Pre-GA Live Non-Admin RBAC Verification (`R-07`):** Execute live automated tests with real non-admin `PROJECT_MANAGER`, `MEMBER`, `CUSTOMER`, `OPERATOR`, and unassigned `USER` accounts plus 2-user concurrent isolation (do not rely solely on `ADMINISTRATOR` sandbox tests).
3. **Production-Sized DB Concurrency & Ingestion Soak Test (`R-02`, `R-04`):** Keep `MAX_CONCURRENT_SEARCHES = 1` as the safe default for `1 CPU` DBs; before deploying to teams with `> 5–8` concurrent triagers, run a `60 s+` multi-launch ingestion soak test on production-sized PostgreSQL CPU (and verify PostgreSQL `statement_timeout` to bound cancelled queries under `R-04`).
4. **Tier XL / Dense-Launch Verification Before Lifting Caps (`R-03`, `R-05`):** Do **not** raise `MAX_LAUNCHES_PER_QUERY` above `200` (or default window above `14d`) without staging benchmarks on **dense launches (`500–2,000` cases/launch)** and **Tier XL (`130K+` cases)** — specifically measuring `BENCH-07` (`Launch attr + Item attr`).
5. **Safe Diagnostic Navigation Wiring (`NAV-01..04`, `R-17`):** Implement atomic `handleNavigateToExecution()`, explicit `failScope: 'all'` for `PASSED`/`SKIPPED`, 3-tier `navigation.kind` (`inspector-or-native` read-only without mutating `anchorRun`), and `rpLinks.ts` `userdebug/all` support for `DEBUG` deep links.
6. **Live Cross-Frame Keyboard Verification (`NAV-06`):** Confirm inside ReportPortal's `service-ui:5.15.6` host iframe (Playwright) that `/`, `Shift+Enter`, `Alt+Shift+F`, `↑/↓`, `Enter`, and `Esc` behave cleanly without triggering unintended RP host shortcuts.

### Explicit UX Tripwires That Would Downgrade to **`NO-GO`**
Switch recommendation to **`NO-GO`** (replacing *Find Test Executions* with a minimal external deep-link shortcut to Native ReportPortal) if any of the following holds true for the target deployment:
1. **Unacceptable live contention:** More than `10–15%` of real user searches return `429 search_busy` during normal post-batch triage *and* DB CPU cannot be scaled to permit `c ≥ 2` without exceeding `10%` ingestion throughput drop.
2. **Multi-launch `DEBUG` / `IN_PROGRESS` is a hard Day-1 must-have:** If stakeholders require cross-launch discovery across *dozens* of currently running or `DEBUG` launches (unsupported by `DefaultLaunchFilterProvider.java:64-70` without upstream RP changes or an external index).
3. **Non-admin `MEMBER` is unexpectedly blocked in live RBAC testing** from executing `filterId` queries (leaving all regular testers permanently trapped inside `K ≤ 18`).
4. **`BENCH-07` (`iattr` queries) exceeds `10–12 s` P95 on real production launch density** even inside the default `14d` window / `≤ 100` launches.
5. **Zero-filter ops refusal:** Operations refuses to allow the single permanent anchor filter `qi-all-default-launches` per governed project *and* stakeholders reject the `K ≤ 18` fallback ceiling.

---

## 5. Readiness Note for Agent B's Prototype Audit (Second Half of Handoff 3)

The final revised interactive HTML prototype is **frozen for Agent B's capability & traceability review**:
- **Revised v2 prototype:** [`design/prototype/index.html`](../design/prototype/index.html) *(zero external CDNs, verified in headless Chrome with **`0` console errors**, **`0` page errors**, **`0px` horizontal overflow** at `1440×900` & `1024×900`, Light/Dark, `en`/`zh-CN`/`zh-TW` `<html lang="zh-HK">`, Compact/Comfortable, all 20 states `S01–S18` incl. `S11b`/`S11c`/`429`/`409`)*
- **Pre-constraint v1 baseline (untouched):** [`design/prototype/index_v1_initial.html`](../design/prototype/index_v1_initial.html)
- **Verified v2 screenshots (`design/screenshots/`):**
  - [`proto_v2_light_1440.png`](../design/screenshots/proto_v2_light_1440.png) — `UX-03` 18 instruments + intra-launch duplicate (`Duplicate on this page`), `Exact match`, `Completed DEFAULT launches only`, `2 att. · Σ5.5s` / `3 att. · Σ22.3s`, verified sort list.
  - [`proto_v2_dark_zhTW_1440.png`](../design/screenshots/proto_v2_dark_zhTW_1440.png) — Dark theme + `zh-TW` (`zh-HK` HK FinTech register), expanded 2-column Launch vs Item Advanced Filters (`0px` inner clip), `BENCH-07` advisory, `S11a` `200/540` partial scope banner, unclipped footer.
  - [`proto_v2_fallback18_light_1440.png`](../design/screenshots/proto_v2_fallback18_light_1440.png) — `UX-08` unconfigured `nick_personal` 0-filter fallback (`Quick scope · up to 18 launches`, `S11b` PM `qi-all-default-launches` setup hint, `Skipped` row without auto-TI badge).
  - [`proto_v2_busy429_1024.png`](../design/screenshots/proto_v2_busy429_1024.png) — `1024×900` responsive viewport showing `S17` HTTP `429 search_busy` card with live disabled `Retry available in 2s…` countdown (`0px` overflow).

All `[Pending Agent B Verification]` placeholders have been removed from `design/UX_RESEARCH.md`, `design/INTERACTION_DESIGN.md`, `design/COMPONENT_SPECIFICATION.md`, `design/UI_STATE_MATRIX.md`, and `design/VISUAL_ACCEPTANCE_CHECKLIST.md`, with v1 → v2 revision changelogs recorded in `INTERACTION_DESIGN.md` and `COMPONENT_SPECIFICATION.md`.
