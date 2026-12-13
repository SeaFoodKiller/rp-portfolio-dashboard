# Find Test Executions — Performance & Correctness POC Tooling

Repeatable, pure Python 3.9+ stdlib POC suite targeting the isolated disposable ReportPortal project **`qi-fte-poc`** (`projectId: 8`).

## Prerequisites

- **Python:** `3.9+` standard library only (zero external pip dependencies — see `requirements.txt`).
- **Transport:** Direct `http.client.HTTPConnection` (keep-alive), deliberately bypassing macOS system HTTP proxy rules that intercept `urllib` on `*.localhost`.
- **Target Origin:** `http://rp-2607.localhost:18080` (ReportPortal `26.0.7`, `service-api:5.15.6`, `commons-dao:5.15.8`, `postgres:18.6`).
- **Credentials (environment only — NEVER commit or log):**
  - Either `RP_API_KEY=<token>` OR `RP_USER=<login> RP_PASS=<password>` supplied inline in shell environment.
- **Optional Resource Telemetry:** `docker` CLI (`rp2607-control-plane` container stats; `metrics-server` is not installed in the `kind` cluster so `kubectl top` returns `Metrics API not available`).

## Safety Invariants

1. All three scripts hard-block protected projects (`clearing`, `risk`, `trading`, `nick_personal`, `qi-ui-stress-validation`, `superadmin_personal`, `default_personal`) and default exclusively to `qi-fte-poc`.
2. `seed_poc.py` and `cleanup_poc.py` run in **dry-run mode** unless `--execute` is passed explicitly.
3. `seed_poc.py` is **incrementally idempotent** via launch attribute `pf.poc_slot` (`L0000..L2999`, plus isolated DEBUG probe `D000`). Upgrading from Tier `S` to `M` appends only missing slots without wiping or duplicating prior launches.
4. `bench_poc.py` creates disposable Saved Filters strictly prefixed with `poc-fte-` and deletes every created filter and `BENCH-17` ingestion probe launch inside `finally` blocks.
5. `cleanup_poc.py` **never** runs automatically; deleting launches requires both `--delete-launches` and `--confirm-project qi-fte-poc` and matches only launches carrying `pf.poc_slot`.

## Dataset Tiers

| Tier | `DEFAULT` Launches | Cases / Launch | Total Statistical Cases | Notes |
|---|---:|---:|---:|---|
| **S** | 18 | 80 | **1,440** | Covers all 18 sample Instrument Types + edge cases (`TEST` leaves, empty `SUITE`, hash collision pair `TC-COL-FB`/`TC-COL-Ea`, retries, hooks, nested steps, logs, `INTERRUPTED` launch `L0017`, missing attributes, colon attribute value, tag-only attribute, EN/ZH long names) + 1 isolated `DEBUG` probe `D000` (10 cases) |
| **M** | 126 | 80 | **10,080** | Incremental build on `S` (+108 launches) |
| **L** | 540 | 80 | **43,200** | Incremental build on `M` (+414 launches) — subject to host RAM/disk/CPU safety stop |
| **XL** | 1,620 | 80 | **129,600** | Escalate only if Tier `L` passes safely and resources permit |
| **Stress** | 3,000 | 80 (or 100) | **240,000** (or **300,000**) | Optional — never claim executed unless actually run |

## Resource Safety Stops

Stop escalating tiers immediately if any of the following occur:
- `rp2607-control-plane` memory exceeds `9.5 GiB / 11.67 GiB` (> 82%) or shows pod `OOMKilled` / restart increments.
- Host free disk drops below `8 GiB`.
- `reportportal-api` returns sustained HTTP `5xx` or timeouts during seeding or `c=1/5` queries.
- `BENCH-17` reporting throughput degrades drastically (`> 50%`) or blocks launch finishing.

## Exact Commands

### 1. Dry-run & Seed Tier S (18 launches / 1,440 stat cases)
```bash
# Dry-run plan check (no credentials required)
python3 engineering/poc/scripts/seed_poc.py --tier S

# Live seed Tier S into qi-fte-poc
RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/seed_poc.py \
  --project qi-fte-poc \
  --tier S \
  --workers 4 \
  --execute
```

### 2. Progressive Scaling (Tier M / Tier L)
```bash
# Tier M (appends L0018..L0125 -> 126 launches / 10,080 stat cases)
RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/seed_poc.py \
  --project qi-fte-poc \
  --tier M \
  --workers 4 \
  --rich-limit 36 \
  --execute

# Tier L (appends L0126..L0539 -> 540 launches / 43,200 stat cases)
RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/seed_poc.py \
  --project qi-fte-poc \
  --tier L \
  --workers 4 \
  --rich-limit 36 \
  --execute
```

### 3. Run Benchmarks (`BENCH-01..20`), Physical Identity Reconciliation & Deep Probes (`P1..P5`)
```bash
RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/bench_poc.py \
  --project qi-fte-poc \
  --tier-label M \
  --warm-iters 10

RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/deep_probes.py \
  --project qi-fte-poc \
  --tier-label M \
  --warm-iters 10
```
Outputs (merged by tier key):
- `engineering/evidence/benchmark-results.json`
- `engineering/evidence/correctness-results.json`
- `engineering/evidence/deep-probes-results.json`

### 4. Manual Cleanup (Optional)
```bash
# Dry-run: list any leftover poc-fte-* Saved Filters
RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/cleanup_poc.py --project qi-fte-poc

# Execute: delete ONLY poc-fte-* Saved Filters
RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/cleanup_poc.py --project qi-fte-poc --execute

# Execute: delete BOTH poc-fte-* Saved Filters AND pf.poc_slot launches (explicit confirmation required)
RP_USER=<user> RP_PASS='<password>' python3 engineering/poc/scripts/cleanup_poc.py \
  --project qi-fte-poc \
  --delete-launches \
  --confirm-project qi-fte-poc \
  --execute
```

> **Note on manifest storage:** Full per-item manifests (`poc/.cache/manifest-qi-fte-poc.json`) are excluded from curated evidence reports to keep git artifacts compact and avoid committing large generated datasets.
