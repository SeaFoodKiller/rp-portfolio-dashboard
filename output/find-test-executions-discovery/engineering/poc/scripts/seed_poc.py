#!/usr/bin/env python3
"""
Repeatable, idempotent, progressive-tier synthetic ReportPortal dataset seeder
for the Find Test Executions Performance & Correctness POC.

Safety invariants:
- Hard allowlist: targets `qi-fte-poc` by default and REFUSES protected active
  projects (`clearing`, `risk`, `trading`, `nick_personal`, `qi-ui-stress-validation`,
  `superadmin_personal`, `default_personal`) unconditionally.
- Dry-run by default; pass `--execute` to write to ReportPortal.
- Incremental idempotency via launch attribute `pf.poc_slot`: seeding Tier M builds on
  Tier S without wiping or duplicating already-finished launches.
- Pure Python 3.9+ stdlib using direct thread-local `http.client.HTTPConnection`
  keep-alive (bypasses macOS system proxy issues on `*.localhost`).
- Reads `RP_API_KEY` OR (`RP_USER` + `RP_PASS`) strictly from environment variables.
  Never writes, prints, or stores credentials.

Dataset tiers (DEFAULT-mode launches, 80 statistical leaf cases per launch):
  S      :    18 launches ->   1,440 statistical cases
  M      :   126 launches ->  10,080 statistical cases
  L      :   540 launches ->  43,200 statistical cases
  XL     : 1,620 launches -> 129,600 statistical cases
  Stress : 3,000 launches -> 240,000 statistical cases (or 300,000 with --cases-per-launch 100)

Optional isolated edge-case probe launch (`--with-debug-probe`, enabled by default):
  D000   : 1 DEBUG-mode launch -> 10 statistical cases (used to verify Path B/C DEBUG
           exclusion vs Path A DEBUG inclusion; tracked separately in the manifest).

Representative Cucumber SDK 2.x hierarchy:
  Launch
   └── Feature / Suite (type: SUITE, hasStats: true)
        └── Scenario (type: STEP [plus 2 type: TEST in slot 0], hasStats: true, hasChildren: false)
             ├── Named Hook (type: BEFORE_METHOD / AFTER_METHOD, hasStats: false)
             ├── Nested Step (type: STEP, hasStats: false)
             ├── Log (POST /api/v1/{project}/log)
             └── Retry (retry: true, retryOf: <priorUuid>, same parent)
"""

from __future__ import annotations

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta, timezone
import http.client
import json
import os
import random
import sys
import threading
import time
import urllib.parse
import uuid
from typing import Any, Dict, List, Optional, Tuple

PROTECTED_PROJECTS = frozenset({
    "clearing",
    "risk",
    "trading",
    "nick_personal",
    "qi-ui-stress-validation",
    "superadmin_personal",
    "default_personal",
})
ALLOWED_PROJECT = "qi-fte-poc"

TIER_LAUNCH_COUNTS = {
    "S": 18,
    "M": 126,
    "L": 540,
    "XL": 1620,
    "Stress": 3000,
}

# 18 representative financial clearing Instrument Types (domain sample data only).
INSTRUMENT_TYPES = [
    "EQ_CASH", "EQ_OPT", "IDX_FUT", "IDX_OPT", "ETF_UNIT", "CBBC",
    "WARRANT", "REIT", "SOV_BOND", "CORP_BOND", "IR_SWAP", "FX_FWD",
    "FX_OPT", "REPO", "STOCK_LOAN", "ADR_DUAL", "SWAP_FUT", "STRUCT_NOTE",
]

ENVIRONMENTS = ["sit", "uat", "stress"]
RUN_TYPES = ["regression", "regression", "regression", "smoke", "adhoc"]
COMPONENTS = [
    "position-engine", "margin-calc", "settlement-router", "novation-core",
    "collateral-pool", "fee-billing", "corporate-actions", "regulatory-report",
]
LAYERS = ["api", "batch", "ui", "contract"]
PRIORITIES = ["p0", "p1", "p2", "p3"]
DEFECT_LOCATORS = ["ti001", "pb001", "ab001", "si001"]

# Two distinct strings with identical 32-bit Java String.hashCode():
# 'F'*31 + 'B' = 2236 == 'E'*31 + 'a' -> "TC-COL-FB" and "TC-COL-Ea" collide!
HASH_COLLISION_A = "TC-COL-FB"
HASH_COLLISION_B = "TC-COL-Ea"

LONG_NAME_EN = (
    "Verify cross-currency multilateral netting position adjustment and intraday variation margin "
    "recalculation after mandatory corporate action entitlement split across clearing participant "
    "segregated house and client omnibus accounts prior to regulatory end-of-day cutoff window "
    "SETTLEMENT_ID_20261204_HKEX_CLEARING_OBLIGATION_BATCH_000000000123456789ABCDEF"
)
LONG_NAME_MIXED = (
    "驗證香港結算交收保證金 Verify HKEX cross-border margin recalculation 核对清算头寸与抵押品估值 "
    "for multi-currency stock-connect settlement instruction"
)

SCENARIO_TEMPLATES = [
    "Verify position adjustment after corporate action",
    "Calculate intraday variation margin call for participant",
    "Validate end-of-day trade novation allocation",
    "Reject malformed settlement instruction missing ISIN",
    "Apply collateral haircut schedule on sovereign bonds",
    "Reconcile omnibus cash balance against central bank",
    "Generate regulatory trade repository batch file",
    "Compute mark-to-market initial margin buffer",
    "Process partial delivery versus payment settlement",
    "Roll over maturing tri-party repo leg pair",
    "Trigger circuit breaker threshold alert on volatility spike",
    "Net bilateral FX forward obligations at fixing",
    "Exercise in-the-money equity option batch expiry",
    "Suspend defaulting clearing member house account",
    "Release pledged securities after margin surplus check",
    "Confirm dividend withholding tax adjustment entry",
]

_TLS = threading.local()


def java_hash_code(s: str) -> int:
    h = 0
    for ch in s:
        h = (31 * h + ord(ch)) & 0xFFFFFFFF
    if h >= 0x80000000:
        h -= 0x100000000
    return h


def parse_origin(origin: str) -> Tuple[str, str, int]:
    p = urllib.parse.urlparse(origin)
    if p.scheme not in ("http", "https"):
        raise ValueError(f"Unsupported scheme: {p.scheme}")
    host = p.hostname or "rp-2607.localhost"
    port = p.port or (443 if p.scheme == "https" else 80)
    return p.scheme, host, port


def get_conn(scheme: str, host: str, port: int, timeout: float = 30.0) -> http.client.HTTPConnection:
    conn = getattr(_TLS, "conn", None)
    if conn is None:
        conn = http.client.HTTPSConnection(host, port, timeout=timeout) if scheme == "https" else http.client.HTTPConnection(host, port, timeout=timeout)
        _TLS.conn = conn
    return conn


def reset_conn() -> None:
    conn = getattr(_TLS, "conn", None)
    if conn is not None:
        try:
            conn.close()
        except Exception:
            pass
        _TLS.conn = None


def resolve_token(scheme: str, host: str, port: int) -> str:
    api_key = os.environ.get("RP_API_KEY", "").strip()
    if api_key:
        return api_key
    user = os.environ.get("RP_USER", "").strip()
    pw = os.environ.get("RP_PASS", "")
    if not user or not pw:
        raise RuntimeError("Set RP_API_KEY or both RP_USER and RP_PASS in environment variables.")
    conn = http.client.HTTPSConnection(host, port, timeout=15) if scheme == "https" else http.client.HTTPConnection(host, port, timeout=15)
    try:
        basic = base64.b64encode(b"ui:uiman").decode("ascii")
        body = urllib.parse.urlencode({"grant_type": "password", "username": user, "password": pw})
        conn.request(
            "POST",
            "/uat/sso/oauth/token",
            body=body,
            headers={
                "Authorization": f"Basic {basic}",
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
        )
        r = conn.getresponse()
        raw = r.read().decode("utf-8", errors="replace")
        if r.status != 200:
            raise RuntimeError(f"Login failed: HTTP {r.status}")
        return str(json.loads(raw)["access_token"])
    finally:
        conn.close()


def rp_req(
    scheme: str,
    host: str,
    port: int,
    token: str,
    method: str,
    path: str,
    payload: Optional[Any] = None,
    retries: int = 3,
    timeout: float = 30.0,
) -> Tuple[int, Any]:
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Accept": "application/json",
        "Authorization": f"Bearer {token}",
        "Connection": "keep-alive",
    }
    if body is not None:
        headers["Content-Type"] = "application/json"

    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            conn = get_conn(scheme, host, port, timeout=timeout)
            conn.request(method, path, body=body, headers=headers)
            resp = conn.getresponse()
            raw = resp.read().decode("utf-8", errors="replace")
            if resp.status >= 500 and attempt < retries - 1:
                time.sleep(0.25 * (attempt + 1))
                continue
            try:
                data = json.loads(raw) if raw else {}
            except Exception:
                data = {"raw": raw[:300]}
            return resp.status, data
        except (http.client.HTTPException, OSError, TimeoutError) as exc:
            last_err = exc
            reset_conn()
            time.sleep(0.2 * (attempt + 1))
    raise RuntimeError(f"HTTP {method} {path} failed after {retries} retries: {last_err}")


def iso_z(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def fetch_existing_slots(scheme: str, host: str, port: int, project: str, token: str) -> Dict[str, Dict[str, Any]]:
    slots: Dict[str, Dict[str, Any]] = {}
    for ep in ("launch", "launch/mode"):
        sep = "&" if "?" in ep else "?"
        page = 1
        while True:
            st, data = rp_req(scheme, host, port, token, "GET", f"/api/v1/{urllib.parse.quote(project)}/{ep}{sep}page.page={page}&page.size=200")
            if st != 200 or not isinstance(data, dict):
                break
            content = data.get("content") or []
            for l in content:
                attrs = l.get("attributes") or []
                slot = next((a.get("value") for a in attrs if a.get("key") == "pf.poc_slot"), None)
                if slot:
                    slots[str(slot)] = {
                        "launchId": l["id"],
                        "uuid": l.get("uuid"),
                        "name": l.get("name"),
                        "mode": l.get("mode"),
                        "status": l.get("status"),
                        "total": int(((l.get("statistics") or {}).get("executions") or {}).get("total") or 0),
                    }
            total_pages = int((data.get("page") or {}).get("totalPages") or 1)
            if page >= total_pages or not content:
                break
            page += 1
    return slots


def tier_label_for_slot(slot_idx: int) -> str:
    if slot_idx < 18:
        return "S"
    if slot_idx < 126:
        return "M"
    if slot_idx < 540:
        return "L"
    if slot_idx < 1620:
        return "XL"
    return "Stress"


def seed_single_launch(
    scheme: str,
    host: str,
    port: int,
    project: str,
    token: str,
    slot_idx: int,
    cases_per_launch: int,
    rich_children: bool,
    base_time: datetime,
    is_debug_probe: bool = False,
) -> Dict[str, Any]:
    rng = random.Random(20261205 + (99999 if is_debug_probe else slot_idx))
    slot_id = "D000" if is_debug_probe else f"L{slot_idx:04d}"
    inst_type = INSTRUMENT_TYPES[slot_idx % len(INSTRUMENT_TYPES)]
    env_name = ENVIRONMENTS[(slot_idx // 6) % len(ENVIRONMENTS)] if not is_debug_probe else "sit"
    day_offset = (slot_idx // 18) if not is_debug_probe else 0
    biz_dt = (base_time - timedelta(days=day_offset)).date()
    biz_date = biz_dt.strftime("%Y-%m-%d")
    cycle_num = "001" if (slot_idx % 2 == 0) else "002"
    cycle_id = f"{biz_dt.strftime('%Y%m%d')}-{cycle_num}"
    run_type = "debug" if is_debug_probe else ("adhoc" if slot_idx % 18 == 16 else ("smoke" if slot_idx % 9 == 4 else "regression"))
    is_interrupted_launch = (not is_debug_probe) and (slot_idx == 17)
    mode = "DEBUG" if is_debug_probe else "DEFAULT"

    # Spread timestamps deterministically so newer slots have later startTime
    l_start = base_time - timedelta(days=day_offset, hours=12) + timedelta(minutes=(slot_idx % 18) * 15)
    launch_uuid = str(uuid.uuid4())
    launch_name = (
        "fte-poc-debug-probe-sit"
        if is_debug_probe
        else f"fte-poc-{inst_type.lower()}-{env_name}-{run_type}"
    )

    launch_attrs: List[Dict[str, str]] = [
        {"key": "pf.poc_slot", "value": slot_id},
        {"key": "pf.poc_tier", "value": "DEBUG_PROBE" if is_debug_probe else tier_label_for_slot(slot_idx)},
        {"key": "pf.env", "value": env_name},
        {"key": "pf.business_date", "value": biz_date},
        {"key": "pf.run_type", "value": run_type},
        {"key": "pf.instrument_type", "value": inst_type},
        {"key": "pf.stream", "value": f"poc-{inst_type.lower()}"},
        {"key": "pf.scope", "value": "partial" if run_type == "smoke" else "full"},
    ]
    # Slot 5 intentionally omits pf.cycle_id to exercise missing launch attributes
    if slot_idx != 5:
        launch_attrs.append({"key": "pf.cycle_id", "value": cycle_id})
    # Slot 6 intentionally carries a colon inside the attribute value
    if not is_debug_probe and slot_idx == 6:
        launch_attrs.append({"key": "pf.ref", "value": "batch:2026:01"})

    q_proj = urllib.parse.quote(project)
    st, l_res = rp_req(
        scheme, host, port, token, "POST", f"/api/v1/{q_proj}/launch",
        {
            "name": launch_name,
            "uuid": launch_uuid,
            "startTime": iso_z(l_start),
            "mode": mode,
            "description": f"FTE POC synthetic launch {slot_id} ({inst_type}, {env_name}, {cycle_id})",
            "attributes": launch_attrs,
        },
    )
    if st not in (200, 201):
        raise RuntimeError(f"startLaunch {slot_id} failed: HTTP {st} {l_res}")

    suite_count = 1 if is_debug_probe else 4
    per_suite = cases_per_launch // suite_count
    non_stat_hooks = 0
    non_stat_steps = 0
    retry_attempts_created = 0
    logs_created = 0
    empty_suites_created = 0
    cur_t = l_start + timedelta(seconds=1)
    pending_logs: List[Dict[str, Any]] = []
    expected_items: List[Dict[str, Any]] = []

    # Slot 0 gets 1 empty SUITE + 2 empty TEST containers (hasStats=true, hasChildren=false, executions.total=0)
    # to prove that `hasStats=true & hasChildren=false` alone leaks empty containers unless `executions.total == 1` is enforced!
    if not is_debug_probe and slot_idx == 0:
        for e_type, e_name in (
            ("SUITE", "Feature: Empty Suite With Zero Scenarios"),
            ("TEST", "Verify empty TEST container probe 1"),
            ("TEST", "Verify empty TEST container probe 2"),
        ):
            empty_uuid = str(uuid.uuid4())
            rp_req(
                scheme, host, port, token, "POST", f"/api/v1/{q_proj}/item",
                {
                    "name": e_name,
                    "uuid": empty_uuid,
                    "startTime": iso_z(cur_t),
                    "type": e_type,
                    "launchUuid": launch_uuid,
                    "hasStats": True,
                },
            )
            rp_req(
                scheme, host, port, token, "PUT", f"/api/v1/{q_proj}/item/{empty_uuid}",
                {"endTime": iso_z(cur_t + timedelta(milliseconds=50)), "status": "PASSED", "launchUuid": launch_uuid},
            )
            empty_suites_created += 1

    global_case_idx = 0
    for s_idx in range(suite_count):
        suite_uuid = str(uuid.uuid4())
        suite_name = f"Feature: {inst_type} Clearing Suite {s_idx + 1}"
        suite_start = cur_t
        st_s, _ = rp_req(
            scheme, host, port, token, "POST", f"/api/v1/{q_proj}/item",
            {
                "name": suite_name,
                "uuid": suite_uuid,
                "startTime": iso_z(suite_start),
                "type": "SUITE",
                "launchUuid": launch_uuid,
                "hasStats": True,
                "codeRef": f"features/{inst_type.lower()}/suite_{s_idx + 1}.feature",
            },
        )
        if st_s not in (200, 201):
            raise RuntimeError(f"start suite {slot_id}/{s_idx} failed: HTTP {st_s}")

        suite_failed = False
        for c_in_suite in range(per_suite):
            idx = global_case_idx
            global_case_idx += 1
            comp = COMPONENTS[(slot_idx + idx) % len(COMPONENTS)]
            layer = LAYERS[idx % len(LAYERS)]
            prio = PRIORITIES[idx % len(PRIORITIES)]

            item_type = "STEP"
            params_list: List[Dict[str, str]] = []
            item_attrs: List[Dict[str, str]] = [
                {"key": "instrument_type", "value": inst_type},
                {"key": "layer", "value": layer},
                {"key": "priority", "value": prio},
            ]
            # Intentionally omit `component` on idx == 15 to test missing item attribute
            if idx != 15:
                item_attrs.append({"key": "component", "value": comp})
            # Tag-only attribute (no key) on idx == 16
            if idx == 16:
                item_attrs.append({"value": "smoke-tag-only"})
            # Key-value overlap check on slot 0 idx 17 (item carries pf.env:uat inside sit launch!)
            if not is_debug_probe and slot_idx == 0 and idx == 17:
                item_attrs.append({"key": "pf.env", "value": "uat"})

            # Determine deterministic scenario name and testCaseId
            if is_debug_probe:
                name = f"Verify position adjustment debug probe case {idx + 1}"
                tc_id: Optional[str] = f"TC-DEBUG-{idx + 1:03d}"
            elif idx == 0:
                # Repeated exact name & testCaseId across ALL launches
                name = "Verify position adjustment after corporate action"
                tc_id = "TC-CORE-001"
            elif idx in (1, 2):
                # Duplicate testCaseId AND identical name WITHIN same launch
                name = "Verify duplicate identity settlement posting"
                tc_id = "TC-DUP-001"
            elif idx in (3, 4, 5):
                # Scenario Outline examples
                ccy = ("HKD", "USD", "CNH")[idx - 3]
                name = "Settle multi-currency clearing obligation <currency>"
                params_list = [{"key": "currency", "value": ccy}]
                tc_id = f"TC-OUTLINE-{inst_type}-{ccy}"
            elif idx == 6:
                name = LONG_NAME_EN
                tc_id = f"TC-LONG-EN-{slot_idx % 18:02d}"
            elif idx == 7:
                name = LONG_NAME_MIXED
                tc_id = f"TC-LONG-ZH-{slot_idx % 18:02d}"
            elif idx in (8, 9):
                # Missing testCaseId (intentionally omitted)
                name = f"Validate unkeyed legacy ledger check {idx - 7}"
                tc_id = None
            elif slot_idx == 0 and idx == 10:
                name = "Verify 32-bit hash collision pair alpha (FB)"
                tc_id = HASH_COLLISION_A
            elif slot_idx == 0 and idx == 11:
                name = "Verify 32-bit hash collision pair beta (Ea)"
                tc_id = HASH_COLLISION_B
            elif slot_idx == 0 and idx in (12, 13):
                # Explicitly tagged edge-case STEP items (empty TEST containers seeded above so stat leaf count is exact 80/launch)
                name = f"Verify statistical leaf preservation case {idx - 11}"
                tc_id = f"TC-LEAF-EDGE-{idx - 11:02d}"
            elif slot_idx == 1 and idx == 10:
                # Unique single-hit scenario for exact benchmark BENCH-02
                name = "Unique canary scenario HKEX margin reconciliation 20261205"
                tc_id = "TC-CANARY-UNIQUE-001"
            else:
                tpl = SCENARIO_TEMPLATES[idx % len(SCENARIO_TEMPLATES)]
                name = f"{tpl} [{inst_type}] #{idx:02d}"
                tc_id = f"TC-{inst_type}-{idx:03d}"

            # Status distribution (~80% PASSED, ~12.5% FAILED, ~6.25% SKIPPED, plus INTERRUPTED on slot 17)
            if is_interrupted_launch and idx >= cases_per_launch - 4:
                status = "INTERRUPTED"
            elif idx % 8 == 2:
                status = "FAILED"
            elif idx % 16 == 14:
                status = "SKIPPED"
            else:
                status = "PASSED"

            if status in ("FAILED", "INTERRUPTED"):
                suite_failed = True

            # Retries on 2 scenarios per launch (idx == 0 recovered PASSED, idx == 18 exhausted FAILED on rich slots)
            do_retry = rich_children and (not is_debug_probe) and idx in (0, 18) and (status in ("PASSED", "FAILED"))
            item_start = cur_t
            dur_ms = rng.randint(120, 4800)
            item_end = item_start + timedelta(milliseconds=dur_ms)
            cur_t = item_end + timedelta(milliseconds=25)

            first_uuid = str(uuid.uuid4())
            start_body: Dict[str, Any] = {
                "name": name,
                "uuid": first_uuid,
                "startTime": iso_z(item_start),
                "type": item_type,
                "launchUuid": launch_uuid,
                "hasStats": True,
                "attributes": item_attrs,
                "codeRef": f"features/{inst_type.lower()}/suite_{s_idx + 1}.feature:{10 + c_in_suite * 6}",
            }
            if tc_id is not None:
                start_body["testCaseId"] = tc_id
            if params_list:
                start_body["parameters"] = params_list

            st_i, _ = rp_req(scheme, host, port, token, "POST", f"/api/v1/{q_proj}/item/{suite_uuid}", start_body)
            if st_i not in (200, 201):
                raise RuntimeError(f"startItem {slot_id}/{idx} failed: HTTP {st_i}")

            final_uuid = first_uuid
            if do_retry:
                # Finish attempt #1 as FAILED
                rp_req(
                    scheme, host, port, token, "PUT", f"/api/v1/{q_proj}/item/{first_uuid}",
                    {
                        "endTime": iso_z(item_start + timedelta(milliseconds=max(50, dur_ms // 2))),
                        "status": "FAILED",
                        "launchUuid": launch_uuid,
                        "issue": {"issueType": "ti001", "comment": "Transient attempt 1 failure"},
                    },
                )
                # Start attempt #2 (retry)
                retry_uuid = str(uuid.uuid4())
                retry_body = dict(start_body)
                retry_body["uuid"] = retry_uuid
                retry_body["startTime"] = iso_z(item_start + timedelta(milliseconds=max(60, dur_ms // 2 + 10)))
                retry_body["retry"] = True
                retry_body["retryOf"] = first_uuid
                rp_req(scheme, host, port, token, "POST", f"/api/v1/{q_proj}/item/{suite_uuid}", retry_body)
                final_uuid = retry_uuid
                retry_attempts_created += 1

            # Optional non-statistical hook + nested step on rich launches (keeps hasChildren=false!)
            if rich_children and (idx % 5 == 0):
                hook_uuid = str(uuid.uuid4())
                h_t = item_start + timedelta(milliseconds=5)
                rp_req(
                    scheme, host, port, token, "POST", f"/api/v1/{q_proj}/item/{final_uuid}",
                    {
                        "name": "Before hook: reset clearing session state",
                        "uuid": hook_uuid,
                        "startTime": iso_z(h_t),
                        "type": "BEFORE_METHOD",
                        "launchUuid": launch_uuid,
                        "hasStats": False,
                    },
                )
                rp_req(
                    scheme, host, port, token, "PUT", f"/api/v1/{q_proj}/item/{hook_uuid}",
                    {"endTime": iso_z(h_t + timedelta(milliseconds=10)), "status": "PASSED", "launchUuid": launch_uuid},
                )
                non_stat_hooks += 1

                step_uuid = str(uuid.uuid4())
                s_t = h_t + timedelta(milliseconds=15)
                rp_req(
                    scheme, host, port, token, "POST", f"/api/v1/{q_proj}/item/{final_uuid}",
                    {
                        "name": f"When participant submits {inst_type} instruction",
                        "uuid": step_uuid,
                        "startTime": iso_z(s_t),
                        "type": "STEP",
                        "launchUuid": launch_uuid,
                        "hasStats": False,
                    },
                )
                rp_req(
                    scheme, host, port, token, "PUT", f"/api/v1/{q_proj}/item/{step_uuid}",
                    {"endTime": iso_z(s_t + timedelta(milliseconds=20)), "status": "PASSED" if status == "PASSED" else status, "launchUuid": launch_uuid},
                )
                non_stat_steps += 1

            finish_body: Dict[str, Any] = {
                "endTime": iso_z(item_end),
                "status": status,
                "launchUuid": launch_uuid,
            }
            if status == "FAILED":
                loc = DEFECT_LOCATORS[(slot_idx + idx) % len(DEFECT_LOCATORS)]
                finish_body["issue"] = {"issueType": loc, "comment": f"Synthetic POC failure ({loc}) in {slot_id}"}
            elif status == "SKIPPED":
                finish_body["issue"] = {"issueType": "NOT_ISSUE"}

            rp_req(scheme, host, port, token, "PUT", f"/api/v1/{q_proj}/item/{final_uuid}", finish_body)

            if rich_children and (status == "FAILED" or idx == 0):
                pending_logs.append({
                    "launchUuid": launch_uuid,
                    "itemUuid": final_uuid,
                    "time": iso_z(item_end - timedelta(milliseconds=10)),
                    "level": "ERROR" if status == "FAILED" else "INFO",
                    "message": (
                        f"AssertionError: expected margin balance matched for {inst_type} in {cycle_id} (slot={slot_id}, idx={idx})"
                        if status == "FAILED"
                        else f"Verified position adjustment completed cleanly in {dur_ms}ms"
                    ),
                })

            expected_items.append({
                "uuid": final_uuid,
                "name": name,
                "type": item_type,
                "status": status,
                "testCaseId": tc_id,
                "hasRetries": do_retry,
                "instrument_type": inst_type,
                "component": None if idx == 15 else comp,
                "layer": layer,
                "priority": prio,
                "suiteName": suite_name,
            })

        rp_req(
            scheme, host, port, token, "PUT", f"/api/v1/{q_proj}/item/{suite_uuid}",
            {"endTime": iso_z(cur_t), "status": "FAILED" if suite_failed else "PASSED", "launchUuid": launch_uuid},
        )

    # Flush logs cleanly in individual POSTs (RP /log accepts single object JSON)
    for lg in pending_logs:
        st_l, _ = rp_req(scheme, host, port, token, "POST", f"/api/v1/{q_proj}/log", lg)
        if st_l in (200, 201):
            logs_created += 1

    launch_status = "INTERRUPTED" if is_interrupted_launch else "FAILED"
    rp_req(
        scheme, host, port, token, "PUT", f"/api/v1/{q_proj}/launch/{launch_uuid}/finish",
        {"endTime": iso_z(cur_t + timedelta(seconds=1)), "status": launch_status},
    )

    # Poll numeric launchId and confirm statistics.executions.total == cases_per_launch
    launch_id = 0
    observed_total = -1
    for _ in range(30):
        st_g, g_data = rp_req(scheme, host, port, token, "GET", f"/api/v1/{q_proj}/launch/uuid/{launch_uuid}")
        if st_g == 200 and isinstance(g_data, dict):
            launch_id = int(g_data.get("id") or 0)
            observed_total = int(((g_data.get("statistics") or {}).get("executions") or {}).get("total") or 0)
            if launch_id > 0 and observed_total == cases_per_launch and g_data.get("endTime") is not None:
                break
        time.sleep(0.2)

    # Fetch numeric itemIds back to record exact physical (project, launchId, itemId) in manifest
    uuid_to_id: Dict[str, int] = {}
    if launch_id > 0:
        page = 1
        while True:
            st_p, p_data = rp_req(
                scheme, host, port, token, "GET",
                f"/api/v1/{q_proj}/item?filter.eq.launchId={launch_id}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page={page}&page.size=300",
            )
            if st_p != 200 or not isinstance(p_data, dict):
                break
            for row in (p_data.get("content") or []):
                exec_total = int(((row.get("statistics") or {}).get("executions") or {}).get("total") or 0)
                if row.get("hasStats") is True and row.get("hasChildren") is False and exec_total == 1:
                    uuid_to_id[str(row.get("uuid"))] = int(row["id"])
            if page >= int((p_data.get("page") or {}).get("totalPages") or 1):
                break
            page += 1

    for it in expected_items:
        it["launchId"] = launch_id
        it["itemId"] = uuid_to_id.get(it["uuid"])

    return {
        "slot": slot_id,
        "slotIndex": slot_idx,
        "tier": "DEBUG_PROBE" if is_debug_probe else tier_label_for_slot(slot_idx),
        "mode": mode,
        "launchId": launch_id,
        "uuid": launch_uuid,
        "name": launch_name,
        "status": launch_status,
        "env": env_name,
        "businessDate": biz_date,
        "cycleId": None if slot_idx == 5 else cycle_id,
        "runType": run_type,
        "instrumentType": inst_type,
        "expectedStatCases": cases_per_launch,
        "observedStatCases": observed_total,
        "mappedLeafIds": len(uuid_to_id),
        "nonStatSuites": suite_count,
        "emptySuites": empty_suites_created,
        "nonStatHooks": non_stat_hooks,
        "nonStatSteps": non_stat_steps,
        "retryAttempts": retry_attempts_created,
        "logsCreated": logs_created,
        "items": expected_items,
    }


def main() -> int:
    ap = argparse.ArgumentParser(description="Progressive synthetic dataset seeder for Find Test Executions POC.")
    ap.add_argument("--origin", default="http://rp-2607.localhost:18080", help="ReportPortal base origin")
    ap.add_argument("--project", default=ALLOWED_PROJECT, help="Isolated disposable project (default: qi-fte-poc)")
    ap.add_argument("--tier", choices=["S", "M", "L", "XL", "Stress"], default="S", help="Target dataset tier")
    ap.add_argument("--cases-per-launch", type=int, default=80, help="Statistical cases per DEFAULT launch (default: 80)")
    ap.add_argument("--workers", type=int, default=4, help="Parallel worker threads (default: 4)")
    ap.add_argument("--rich-limit", type=int, default=36, help="Number of slots (0..N-1) to attach nested hooks/steps/retries/logs")
    ap.add_argument("--no-debug-probe", action="store_true", help="Skip seeding the isolated DEBUG-mode probe launch D000")
    ap.add_argument("--manifest", default="", help="Path to write expected-results manifest JSON (merged incrementally)")
    ap.add_argument("--execute", action="store_true", help="Execute live writes (dry-run if omitted)")
    args = ap.parse_args()

    project = args.project.strip()
    if project.lower() in PROTECTED_PROJECTS or project != ALLOWED_PROJECT:
        print(f"REFUSED: Project '{project}' is protected or outside disposable allowlist ({ALLOWED_PROJECT}).", file=sys.stderr)
        return 2
    if args.cases_per_launch < 20 or args.cases_per_launch % 4 != 0:
        print("REFUSED: --cases-per-launch must be >= 20 and divisible by 4.", file=sys.stderr)
        return 2

    target_launches = TIER_LAUNCH_COUNTS[args.tier]
    target_cases = target_launches * args.cases_per_launch
    print(f"[seed_poc] origin={args.origin} project={project} tier={args.tier} launches={target_launches} stat_cases={target_cases} workers={args.workers} mode={'EXECUTE' if args.execute else 'DRY-RUN'}")
    print(f"[seed_poc] hash collision pair verified: hash({HASH_COLLISION_A!r})={java_hash_code(HASH_COLLISION_A)} hash({HASH_COLLISION_B!r})={java_hash_code(HASH_COLLISION_B)}")
    assert java_hash_code(HASH_COLLISION_A) == java_hash_code(HASH_COLLISION_B)

    if not args.execute:
        print("[seed_poc] Dry-run only. Re-run with --execute to seed.")
        return 0

    scheme, host, port = parse_origin(args.origin)
    token = resolve_token(scheme, host, port)

    existing = fetch_existing_slots(scheme, host, port, project, token)
    print(f"[seed_poc] existing pf.poc_slot launches found: {len(existing)}")

    manifest_path = args.manifest.strip() or os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
        ".cache",
        f"manifest-{project}.json",
    )
    os.makedirs(os.path.dirname(manifest_path), exist_ok=True)
    manifest: Dict[str, Any] = {"project": project, "launchesBySlot": {}}
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                loaded = json.load(f)
                if isinstance(loaded, dict) and loaded.get("project") == project:
                    manifest = loaded
        except Exception:
            pass

    base_time = datetime(2026, 12, 5, 0, 0, 0, tzinfo=timezone.utc)
    todo: List[Tuple[int, bool]] = []
    if not args.no_debug_probe and "D000" not in existing:
        todo.append((0, True))
    for i in range(target_launches):
        slot_id = f"L{i:04d}"
        if slot_id not in existing:
            todo.append((i, False))

    print(f"[seed_poc] launches to seed now: {len(todo)} (skipping {len(existing)} already present)")
    t0 = time.perf_counter()
    completed = 0
    errors = 0

    if todo:
        with ThreadPoolExecutor(max_workers=max(1, min(12, args.workers))) as ex:
            futs = {}
            for slot_idx, is_dbg in todo:
                rich = is_dbg or (slot_idx < args.rich_limit) or (slot_idx % 10 == 0)
                cpl = 10 if is_dbg else args.cases_per_launch
                fut = ex.submit(
                    seed_single_launch,
                    scheme, host, port, project, token,
                    slot_idx, cpl, rich, base_time, is_dbg,
                )
                futs[fut] = ("D000" if is_dbg else f"L{slot_idx:04d}")

            for fut in as_completed(futs):
                sid = futs[fut]
                try:
                    rec = fut.result()
                    manifest["launchesBySlot"][sid] = rec
                    completed += 1
                    if completed % 6 == 0 or completed == len(todo):
                        elapsed = time.perf_counter() - t0
                        rate = completed / max(elapsed, 0.001)
                        print(f"  progress: {completed}/{len(todo)} ({rate:.2f} launches/s) last={sid} id={rec['launchId']} obs={rec['observedStatCases']}/{rec['expectedStatCases']} mapped={rec['mappedLeafIds']}")
                except Exception as exc:
                    errors += 1
                    print(f"  ERROR slot={sid}: {exc}", file=sys.stderr)

    # Summarize exact cardinality
    by_slot = manifest["launchesBySlot"]
    def_launches = [v for k, v in by_slot.items() if k.startswith("L")]
    dbg_launches = [v for k, v in by_slot.items() if k.startswith("D")]
    summary = {
        "updatedAt": iso_z(datetime.now(timezone.utc)),
        "targetTier": args.tier,
        "defaultLaunches": len(def_launches),
        "defaultStatCasesExpected": sum(int(v.get("expectedStatCases", 0)) for v in def_launches),
        "defaultStatCasesObserved": sum(int(v.get("observedStatCases", 0)) for v in def_launches),
        "defaultMappedLeafIds": sum(int(v.get("mappedLeafIds", 0)) for v in def_launches),
        "debugProbeLaunches": len(dbg_launches),
        "debugProbeStatCases": sum(int(v.get("expectedStatCases", 0)) for v in dbg_launches),
        "nonStatSuites": sum(int(v.get("nonStatSuites", 0)) for v in by_slot.values()),
        "emptySuites": sum(int(v.get("emptySuites", 0)) for v in by_slot.values()),
        "nonStatHooks": sum(int(v.get("nonStatHooks", 0)) for v in by_slot.values()),
        "nonStatSteps": sum(int(v.get("nonStatSteps", 0)) for v in by_slot.values()),
        "retryAttempts": sum(int(v.get("retryAttempts", 0)) for v in by_slot.values()),
        "logsCreated": sum(int(v.get("logsCreated", 0)) for v in by_slot.values()),
        "hashCollisionPair": [HASH_COLLISION_A, HASH_COLLISION_B],
        "hashCollisionCode": java_hash_code(HASH_COLLISION_A),
        "instrumentTypesCount": len(INSTRUMENT_TYPES),
        "seedWallSeconds": round(time.perf_counter() - t0, 2),
        "seedErrors": errors,
    }
    manifest["summary"] = summary

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False)

    print(f"[seed_poc] DONE in {summary['seedWallSeconds']}s | errors={errors}")
    print(f"[seed_poc] summary: {json.dumps(summary, indent=2)}")
    print(f"[seed_poc] manifest written to: {manifest_path}")
    return 1 if errors > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
