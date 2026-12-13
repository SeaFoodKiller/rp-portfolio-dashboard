# Find Test Executions — Product Design & Technical Feasibility Package

> **Recommendation:** **`CONDITIONAL GO`** *(Verified through Tier L: `540` launches / `43,200` statistical cases; Tiers `XL` & `Stress` `UNEXECUTED`)*  
> **Core Principle:** *Find Test Executions locates. Project Dashboard diagnoses. Portfolio Dashboard governs. Native ReportPortal manages and aggregates.*  
> **Baseline:** `NickYin0125/rp-portfolio-dashboard` · `v1.1-product-craft` @ `bfdc56bf98742b8db0dc898397c8cdbb9f0c4c69` (`v0.5.7`) · ReportPortal `26.0.7` (`service-api@5.15.6` `5a23b218…` · `commons-dao@5.15.8` `8f8d4a79…` · `postgres:18.6`)  
> **Scope Compliance:** Pure pre-implementation discovery package — **0 production source files modified**, **0 secrets persisted**, **0 existing user Saved Filters altered**.  
> **Date:** 2026-12-05

---

## Executive Quick Links

- **[FINAL_DECISION.md](FINAL_DECISION.md)** — Executive summary, `CONDITIONAL GO` verdict, 10-question Product Integrity Review, benchmark targets, 6 pre-GA conditions, and `NO-GO` tripwires.
- **[PRODUCT_CONTRACT.md](PRODUCT_CONTRACT.md)** — Authoritative non-negotiable constraints, verified baseline snapshot, and Task Amendment rules.
- **[joint-review/FINAL_DESIGN.md](joint-review/FINAL_DESIGN.md)** — Unified post-handoff MVP product & technical design specification.
- **[design/prototype/index.html](design/prototype/index.html)** — Self-contained revised **v2 interactive HTML prototype** *(open locally via `file://`, zero external CDNs, clearly labeled mock data aligned to `service-api@5.15.6`)*.
- **[IMPLEMENTATION_BACKLOG.md](IMPLEMENTATION_BACKLOG.md)** — Proposed phased MVP backlog *(proposal only — pending GO & Phase 0 gates)*.

---

## Directory Structure

```text
output/find-test-executions-discovery/
├── README.md                                        # This navigation guide
├── PRODUCT_CONTRACT.md                              # Non-negotiable constraints & baseline snapshot
├── FINAL_DECISION.md                                # Consolidated GO / CONDITIONAL GO / NO-GO decision
├── IMPLEMENTATION_BACKLOG.md                        # Proposed MVP backlog & pre-GA gates (proposal only)
├── design/                                          # Agent A — Senior Product Designer / UI/UX
│   ├── EXISTING_UI_AUDIT.md                         # Live v0.5.7 UI & #pj-global-search audit
│   ├── UX_RESEARCH.md                               # 5 core questions & UX-01..UX-10 journeys
│   ├── INTERACTION_DESIGN.md                        # 3 entry-point options + 3 modal/drawer/palette options + v2 changelog
│   ├── COMPONENT_SPECIFICATION.md                   # Exact tokens, anatomy, Launch vs Item separation + v2 changelog
│   ├── UI_STATE_MATRIX.md                           # 20 states (S01..S18 incl. S10a/b, S11a/b/c) in en / zh-CN / zh-TW
│   ├── VISUAL_ACCEPTANCE_CHECKLIST.md               # 44 verifiable visual/a11y acceptance checks (VA-01..44)
│   ├── prototype/
│   │   ├── index.html                               # Revised v2 final interactive prototype (post-Handoff 2)
│   │   └── index_v1_initial.html                    # Initial v1 pre-constraint baseline prototype (untouched)
│   └── screenshots/                                 # 7 live v0.5.7 captures + 4 v2 prototype captures (11 PNGs)
├── engineering/                                     # Agent B — Senior Backend / Full-stack Engineer
│   ├── EXISTING_ARCHITECTURE_REVIEW.md              # BFF + ProjectChrome / shared.q / URL sync audit
│   ├── API_FEASIBILITY_REPORT.md                    # Upstream Java line-cited findings F-01..F-11 + live tests
│   ├── API_CAPABILITY_MATRIX.md                     # Paths A–E + Strategy A+ + autocomplete & sort matrix
│   ├── SAVED_FILTER_STRATEGY.md                     # Strategies A, B, C & recommended Strategy A+
│   ├── QUERY_CONTRACT.md                            # Minimal proposed read-only BFF query contract
│   ├── DATA_CORRECTNESS_REPORT.md                   # 14 edge cases + 43,200/43,200 exact identity reconciliation
│   ├── SECURITY_REVIEW.md                           # Auth, Path E cross-project leak, OPERATOR 403, cache isolation
│   ├── PERFORMANCE_BENCHMARK.md                     # Progressive S -> M -> L benchmarks (BENCH-01..20) & probes P1–P5
│   ├── INTEGRATION_FEASIBILITY.md                   # 9-row execution navigation matrix & shared.q isolation
│   ├── TECHNICAL_RISK_REGISTER.md                   # Prioritized risks R-01..R-20 & NO-GO triggers
│   ├── poc/                                         # Repeatable Python 3.9 stdlib POC tooling (qi-fte-poc)
│   │   ├── README.md
│   │   ├── requirements.txt
│   │   └── scripts/                                 # seed_poc.py, bench_poc.py, deep_probes.py, cleanup_poc.py
│   └── evidence/
│       ├── benchmark-results.json                   # S, M, L raw benchmark records (XL/Stress marked UNEXECUTED)
│       ├── correctness-results.json                 # Exact physical identity reconciliation records
│       ├── deep-probes-results.json                 # P1–P5 probe records
│       └── sanitized-api-responses/                 # 42 sanitized live HTTP JSON captures (0 secrets)
└── joint-review/                                    # Mandatory Cross-Agent Handoffs 1, 2 & 3
    ├── HANDOFF_1_DESIGN_REQUIREMENTS.md             # Agent A -> Agent B prioritized requirements
    ├── HANDOFF_2_API_CONSTRAINTS.md                 # Agent B -> Agent A verified API constraints
    ├── AGENT_A_REVIEW_OF_ENGINEERING.md             # Agent A independent Handoff 3 UX critique
    ├── AGENT_B_REVIEW_OF_PROTOTYPE.md               # Agent B independent Handoff 3 audit of index.html
    ├── DESIGN_ENGINEERING_TRACEABILITY.md           # Shared requirement -> API -> evidence -> UI matrix
    ├── CROSS_AGENT_REVIEW.md                        # Lead Agent synthesis + D-01..D-11 disposition log
    ├── PRODUCT_VALUE_EVALUATION.md                  # Comparative evaluation vs Native RP & Dashboard
    └── FINAL_DESIGN.md                              # Authoritative unified MVP specification
```

---

## Disposable Sandbox Cleanup Note (`qi-fte-poc`)

All destructive/seeding experiments ran strictly inside the isolated disposable project **`qi-fte-poc`** (`projectId: 8`, `540` `DEFAULT` + `1` `DEBUG` launch, **`0` leftover Saved Filters**). Existing projects (`clearing`, `risk`, `trading`, `nick_personal`, `qi-ui-stress-validation`) and `clearing`'s 1 Saved Filter (`id=9`) were untouched. To clean up disposable launches in `qi-fte-poc` manually later, see [engineering/poc/README.md](engineering/poc/README.md) (`cleanup_poc.py` requires explicit `--confirm-project qi-fte-poc`).
