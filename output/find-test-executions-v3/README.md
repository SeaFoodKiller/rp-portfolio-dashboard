# Find Test Executions — V3 Final Release Candidate Package (`0.6.0-rc4`, Preparing `v0.6.0`)

> **CHECKPOINT 1:** **`APPROVED`** (`2026-12-06T18:07:45+08:00`) · §4.2 decisions resolved (`2026-12-06T18:11:31+08:00`)  
> **CHECKPOINT 2 ROUND 1:** **`HOLD`** (`2026-12-07T21:24:59+08:00`) — Stage 2.1 Operational Hardening (`H-01..H-06`) authorized  
> **CHECKPOINT 2 ROUND 2:** **`SCOPE FROZEN & FINAL RELEASE PREPARATION AUTHORIZED`** (`2026-12-08T19:26:17+08:00`)  
> **FINAL RELEASE TAG (`v0.6.0`) & PILOT ACTIVATION STATUS:** **`PENDING — AWAITING INITIATING USER AUTHORIZATION`**  
> **Candidate Status (`0.6.0-rc4`):** **`READY FOR FINAL RELEASE & PILOT AUTHORIZATION WITHIN FROZEN OPERATING ENVELOPE`** (`84 / 84` canonical QA cases **PASS**, `19 / 19` live UX cases **PASS**, **`0` open defects** — `DEF-QA-S21-001` & `DEF-QA-S2-006` `VERIFIED_FIXED`; low-concurrency interactive operation accepted, general multi-user `RG-02` / `W3b` `11.11%` deferred; staging **default-off** at **Helm Rev `63`**, pod `rp-portfolio-86cdd77764-qkxsl`).

---

## Start Here — Final Release Candidate (`0.6.0-rc4`) Authoritative Docs

- **Consolidated Release Notes, Operating Envelope, Limitations & Deployment Guide:** [CURRENT_RELEASE.md](../../CURRENT_RELEASE.md)
- **Machine-Readable Release Candidate Manifest:** [RELEASE_MANIFEST.json](../../RELEASE_MANIFEST.json)
- **Final `0.6.0-rc4` Traceability Manifest (`180` hashed build inputs, frozen commit `808b1e85`):** [stage2/RC4_TRACEABILITY_MANIFEST.json](stage2/RC4_TRACEABILITY_MANIFEST.json)
- **Governance Sign-Off Ledger (`7.0.0-rc4-pending`):** [acceptance/HUMAN_ACCEPTANCE_RECORD.md](acceptance/HUMAN_ACCEPTANCE_RECORD.md) *(§5.4B Final Release & Pilot Activation strictly unsigned / unchecked)*
- **Independent QA Addendum (`rc3` Stage 2.1 + `rc4 §7` Targeted Regression, `84/84 PASS`, `0` open defects):** [stage2/qa-evidence/STAGE21_QA_ADDENDUM.md](stage2/qa-evidence/STAGE21_QA_ADDENDUM.md) · [stage2/qa-evidence/staging-results-rc4.json](stage2/qa-evidence/staging-results-rc4.json) · [stage2/qa-evidence/staging-results-rc3.json](stage2/qa-evidence/staging-results-rc3.json)
- **Versioned QA Test Case Inventory (`4.3.0-rc4`, `84/84 PASS`):** [qa/TEST_CASE_INVENTORY.md](qa/TEST_CASE_INVENTORY.md) · [qa/test-cases.json](qa/test-cases.json)
- **Independent Live Chrome UX Report (`rc1 → rc2 → rc3 §11`, `19/19 PASS`, `0` open UX defects; `rc4` bundle parity verified):** [ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md](ux-verification/stage2/STAGE2_UX_VERIFICATION_REPORT.md)
- **Anchor Filter, Sizing, CI Monitoring & Kill-Switch Ops Runbook:** [stage2/ANCHOR_FILTER_RUNBOOK.md](stage2/ANCHOR_FILTER_RUNBOOK.md)
- **Stage 2.1 Perf Investigation & Historical Stage 2 Records:** [stage2/STAGE21_INVESTIGATION_AND_CHANGES.md](stage2/STAGE21_INVESTIGATION_AND_CHANGES.md) · [acceptance/STAGE21_ACCEPTANCE_ADDENDUM.md](acceptance/STAGE21_ACCEPTANCE_ADDENDUM.md) · [acceptance/CHECKPOINT_2_RELEASE_PACKAGE.md](acceptance/CHECKPOINT_2_RELEASE_PACKAGE.md) · [stage2/qa-evidence/STAGE2_QA_REPORT.md](stage2/qa-evidence/STAGE2_QA_REPORT.md)

---

## Frozen Candidate Build, Envelope & Rollback Reference

- **Frozen Candidate Source Commit:** `v1.1-product-craft` @ **`808b1e85d7fb2155b16bb751587dc47d54a1209b`** (`0`-byte diff under `bff/`, `prototype/`, `deploy/`; official `v0.6.0` tag NOT published)
- **Verified Container Image:** `rp-portfolio:0.6.0-rc4` (Docker Image ID `sha256:44446c70edeca9ac15a89d68c18ab197a571599ad438dffb8d81be6d08f05668`, containerd OCI `sha256:3b96f3eb942b8de7d616ab78e3604311062509df612040936d952c42ff71910a`, `165,661,826 B`, `linux/arm64`) · Helm Chart **`0.3.0-rc.4`**
- **Frozen Operating Envelope:** `reportportal-api >= 2 CPU / 2 GiB`, `reportportal-postgresql >= 2 CPU / 1 GiB` *(2 GiB recommended)*, `rp-portfolio 250m / 256 MiB`, `replicas=1`, `strategy=Recreate` when enabled, `search.maxConcurrent=1`, `search.maxLaunches=50`, `search.maxEstimatedItems=8000` (single-launch exception `>= 1`), `search.pathDMaxLaunches=18`, `search.abortDrainHoldMs=3000`, `search.abortDrainHoldHeavyMs=8000`, `preStop: sleep 5`, `terminationGracePeriodSeconds: 40`, default-off (`search.enabled=false`, `search.allowedProjects=""`)
- **Current Isolated Staging Revision:** Helm **`Rev 63`** (`rp-portfolio-86cdd77764-qkxsl`, `search.enabled=false`, `search.allowedProjects=""`, `404 search_feature_disabled`, `0` transition `503`/`504`s)
- **Preserved Rollback Baseline:** Frozen `v0.5.7` (`bfdc56b`, tag `v0.5.7`, Helm Chart `0.2.1`, loaded image `rp-portfolio:0.5.7` `sha256:286fdccb92e1...`; see [ANCHOR_FILTER_RUNBOOK.md §6](stage2/ANCHOR_FILTER_RUNBOOK.md) for Helm rollback / `git archive v0.5.7` recovery when Helm `--history-max` prunes older sandbox revisions)

---

## Stage 1 & Historical Design / Contract Index (Preserved Untouched)

- **Baseline Check:** [BASELINE_CHECK.md](BASELINE_CHECK.md)
- **Approved Stage 1 Reference Prototype (V3.2 Final / V3.3.1):** [prototype/option-hybrid-v33.html](prototype/option-hybrid-v33.html) · [prototype/index.html](prototype/index.html) · *Baseline refs:* [V3.2.1](prototype/option-hybrid-final.html) · [Opt A](prototype/option-a-workspace-sheet.html) · [Opt B](prototype/option-b-split-drawer.html) · [Opt C](prototype/option-c-command-focus.html)
- **Design Specs:** [design/STAGE2_DESIGN_GUIDANCE.md](design/STAGE2_DESIGN_GUIDANCE.md) · [design/V32_FINAL_REFINEMENT_NOTES.md](design/V32_FINAL_REFINEMENT_NOTES.md) · [design/V32_DESIGN_SPEC.md](design/V32_DESIGN_SPEC.md) · [design/V3_DESIGN_EXPLORATION.md](design/V3_DESIGN_EXPLORATION.md)
- **Finalized Backend Contract (`3.0.0-rc2`):** [contract/BACKEND_CONTRACT_V3.md](contract/BACKEND_CONTRACT_V3.md) · [contract/API_SCHEMA_V3.md](contract/API_SCHEMA_V3.md) · [contract/CONCURRENCY_AND_ROLLOUT_V3.md](contract/CONCURRENCY_AND_ROLLOUT_V3.md) · [contract/CONTRACT_DIFF_V2_TO_V3.md](contract/CONTRACT_DIFF_V2_TO_V3.md) · [contract/V32_COMPATIBILITY_REVIEW.md](contract/V32_COMPATIBILITY_REVIEW.md)
- **Stage 1 Walkthrough Pack & QA Plans:** [acceptance/HUMAN_ACCEPTANCE_PACK.md](acceptance/HUMAN_ACCEPTANCE_PACK.md) · [qa/CONTRACT_COVERAGE_REVIEW.md](qa/CONTRACT_COVERAGE_REVIEW.md) · [qa/STAGING_RELEASE_EVIDENCE_PLAN.md](qa/STAGING_RELEASE_EVIDENCE_PLAN.md)
- **Stage 1 Prototype UX Reports:** [ux-verification/UX_VERIFICATION_V33.md](ux-verification/UX_VERIFICATION_V33.md) · [ux-verification/UX_VERIFICATION_V32.md](ux-verification/UX_VERIFICATION_V32.md) · [ux-verification/UX_VERIFICATION_REPORT.md](ux-verification/UX_VERIFICATION_REPORT.md)
