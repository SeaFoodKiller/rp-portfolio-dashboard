# Owner Release Decision & Acceptance Receipt — Quality Intelligence Suite `0.6.3`

> **Decision:** **Owner UAT completed; approved for `0.6.3` release.**  
> **Date:** `2026-12-19` (`Asia/Shanghai`)  
> **Supersedes:** Earlier `Owner UAT: PENDING` status recorded in the preserved historical `2026-12-19` closeout files in this directory (`EVIDENCE_INDEX.md`, `OWNER_UAT_GUIDE_ZH.md`, `INDEPENDENT_RELEASE_REVIEW.md`, `DATA_ACCEPTANCE.md`, `release_manifest.json`, `scenario_dataset_manifest.json`). Those historical files are intentionally preserved unchanged.

## 1. Release Promotion Identity

- **Accepted Candidate Branch / Source:** `qi_craft_implementation_062` @ `ebc2e4904a974cd5c6934ff152625c229c973782` (evidence index `8cb8e135eca36c039f05cc2961a2d26f4e9c6efa`)
- **Integrated Release Branch:** `v1.1-product-craft`
- **Build Source Commit (`0.6.3`):** `b123d70b0b9542e25e17e287189f5fd84ca7f91e`
- **Release Tag:** `v0.6.3` (annotated tag on the documentation-only release record commit immediately following `b123d70`)
- **Formal Artifact Versions:** Application `0.6.3` · Helm Chart `rp-portfolio` `0.3.3` (`appVersion: "0.6.3"`) · REMOTE Plugin `portfolio-overview` `0.6.3`
- **Deployed Local Image (`linux/arm64`):** `rp-portfolio:0.6.3` (`sha256:8361d29c6d2063204a7c4ab6113cf29a36f42fcf929166fa9aa8493107c120b6`, local `rp-2607` Helm rev `68` on `/portfolio/`)
- **Immediate Rollback Baseline:** `v0.6.2` (`757150829e6ea8255fef57e9d9ec31850dcdc6a7`, Chart `0.3.2`, Helm rev `67`, `rp-portfolio:0.6.2`)

## 2. Owner-Accepted Scope & Operational Limitations *(Not Fixed — Explicitly Accepted)*

The following boundaries are recorded as **Owner-accepted operational limitations / not fixed** (not `verified_fixed`):

1. **Temporary two-environment UAT refresh helper (`seeder/qi_craft_scenario.py refresh --apply-k8s`):** Sequential, non-atomic ConfigMap update for temporary UAT comparison deployments only; no further coordination/rollback engineering is required for `0.6.3`. Never touches formal `/portfolio/`.
2. **Interrupted synthetic scenario seeding (`seeder/qi_craft_scenario.py seed`):** No automatic interrupted-run recovery. If seeding stops midway, the Owner manually deletes the specific residual synthetic Launch in ReportPortal and reruns.
3. **Historical UAT cards & `g2` dataset records:** Generation `qi-craft-uat-20261219-g2` launch IDs (`#23805..#23825`), expiry timestamp (`2026-12-20T03:50:00Z`), and temporary `/portfolio-craft/` links remain historical UAT evidence only.
4. **Excluded scope preserved:** Overview R6, TEST-11 pagination jump controls, RP Auto-Analyzer engineering, and further UI/performance exploration remain out of scope.

## 3. Post-Release Effectiveness Note

Actual workplace effectiveness of Portfolio A/B and Project A/B will be evaluated during subsequent real usage and is not claimed as already measured in this release receipt.
