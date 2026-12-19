# QI Craft Scenario Closeout — Durable Evidence Index (2026-12-19)

- **Owner UAT Status:** **`READY FOR OWNER UAT — OWNER UAT: PENDING`**
- **Tested Product / Source Commit (`candidate_source_commit`):** `ebc2e4904a974cd5c6934ff152625c229c973782`
- **Pinned Comparison Baseline (`v0.6.2`):** `757150829e6ea8255fef57e9d9ec31850dcdc6a7`
- **Tested Candidate Image:** `rp-portfolio:0.6.2-qi-craft-ebc2e49` (`local_image_id`: `sha256:e73570d384c0329ce5145890bd92f05af3acd13d4e8c4c994a6f434fa7e3d8f3`, bundle `assets/index-B1CiWGlq.js`)
- **Active Scenario Generation:** `qi-craft-uat-20261219-g2` (`as_of = 2026-12-19T02:35:00Z`, earliest natural expiry `2026-12-20T03:50:00Z` / `2026-12-20 11:50 Asia/Shanghai`)
- **Shared Business Config Fingerprint (`streams.yaml`):** `2cc50733222bd17e4fa2313d71d9138333715f03ee86ebf64e3d8318f2c4d6fb` (identical across candidate and isolated 0.6.2 baseline comparison app)
- **Durable Full Archive (includes 36+ real Chrome PNGs, raw runner JSONs/logs, and offline `visual-craft-lab.html`):**
  - Path: `output/qi-craft-implementation-20261219-ebc2e49.zip` (`22M`)
  - SHA-256: `d00b5e0913a5267e6c0955086f9c691eb89bb871cdc9e7983b68573c45a74ebc`

## Live Verified Entry Points (Local `rp-2607`)

- **Candidate Standalone:** http://rp-2607.localhost:18080/portfolio-craft/#/
- **Same-Data 0.6.2 Baseline Comparison:** http://rp-baseline-062.localhost:18080/portfolio/#/ (RP UI login: http://rp-baseline-062.localhost:18080/ui/#login)
- **Real RP Host Candidate Plugin (`portfolio-overview-craft`, `type=9`):**
  - http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/portfolio-craft
  - http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/project-quality-craft
- **Stable 0.6.2 (Untouched):** http://rp-2607.localhost:18080/portfolio/#/ (Helm rev 67, plugin `portfolio-overview` `type=8`)

## Tested Scenario Refresh Command

```bash
set -a && source ~/.rp2607-closeout.env && set +a
python3 seeder/qi_craft_scenario.py refresh --apply-k8s
```

## Artifact SHA-256 Manifest

| Artifact (relative to `output/qi-craft-implementation/`) | SHA-256 |
| --- | --- |
| `OWNER_UAT_GUIDE_ZH.md` | `4848d4be9e614cf52771839c16d29ccdb0edd85832f4021af069b9f48abd15fa` |
| `IMPLEMENTATION_AND_HANDOFF.md` | `fb302102a8795469be490bd829e4e12b75048e13858c9c25c28dc89ab49bfd8d` |
| `DATA_ACCEPTANCE.md` | `f86665c397530b659e0d0d97e46f8d56af1df1f80a32fb0d76ea40952362ab0a` |
| `TEST_ACCEPTANCE.md` | `3b7d87ea77d5bacfd2b2de446c147a2c4ff67387d7ad8e8ad741d2aed0c96e62` |
| `UI_UX_ACCEPTANCE.md` | `717f979956658cf4e82fea97c83604d7194e9093e6df16ee1c19e9a664d03231` |
| `INDEPENDENT_RELEASE_REVIEW.md` | `671b85ac2082c4767478ca750eae82b26a428ffa7292bda83cb258e7a775d526` |
| `visual-craft-lab.html` | `720be182b1d2d948196303f5cdb71ef4f72c3059b43ba5fda4470526ef79c1dc` |
| `scenario_dataset_manifest.json` | `a9a14f28da9c4668a2d8c0fb4e79ba55d78592d84ed68cea2266964c11def979` |
| `release_manifest.json` | `7f270daf83b80c6c044cac2861774583ac811de7d83c2fe932c7da33f94ff4f1` |
| `fixture_manifest.json` | `a61ea475758bc0ce8b7cbf68528006ebb824460540ba0b4247b20aa375c2f553` |
| `baseline_test_inventory.json` | `0050f79b93bf2ebf1c84b9d6c0c1e1981e08ce7549541bdc89beb96e7cea807e` |
| `traceability_results.json` | `91371ec7787c8be2fad2d2e800a56a1f1c0f9dfefc87dd25b10730cfb7c4b899` |
| `branch_acceptance_results.json` | `4199e30dd5f4bd9c5e5b45ffcf2a2c9cb5ea1ddcb221138c6a82bcca933bd688` |
| `evidence/final/validate_branch_acceptance_final.log` | `ed052a29326cd261f41ba11bb09829d324a665c22866ba8fd7a2555923f7ad23` |
| `evidence/final/er01_deployed_verification.json` | `fc1d383aeb5de5bfda95a7aef51dd5b9dc701497fbfe9a2b4efcd75167dc1e27` |
| `evidence/final/er04_ab_scale_waiting_final.json` | `399ba15a6d55534952715faa68719f455bd54c5e4bbd8db95c83bf181486c11c` |
| `evidence/closeout_phase2/er01_prefix_repro.json` | `a8b54692cc1f346f013138bd17e08dcab02ae45f48481c8e632004215059ce83` |
| `evidence/closeout_final/capture_meta_final.json` | `d2bd4521fd706c3717ab53efea79f6937256d2d476631e80afb35f34b367e2f8` |

*Note: This commit contains documentation and evidence index files ONLY under `docs/evidence/qi-craft-closeout-20261219/` (`git diff ebc2e49..HEAD -- bff/ prototype/ deploy/ seeder/ config/ fixtures/` is empty). The tested candidate source commit remains `ebc2e4904a974cd5c6934ff152625c229c973782`.*
