#!/usr/bin/env python3
"""
QI Craft Production-Like Business Scenario Seeder, Independent Verifier & UAT Refresh CLI.

Pure Python 3 stdlib (zero third-party dependencies). Reuses the ReportPortal 5.15.6
keep-alive HTTP/1.1 REST API pattern from `tools/quality-simulator/generate_ui_stress_dataset.py`
and preserves all existing Portfolio / Project Quality governance contracts.

Operations:
  preview  — Print planned projects, streams, launches, leaf cases, anchor & freshness (zero writes).
  seed     — Create one generation identified by `--generation` and `--as-of` (reuses already-completed
             launches; if seeding stops midway, manually remove the specific residual synthetic Launch
             in ReportPortal and rerun—automatic interrupted-run recovery is not provided).
  verify   — Independently reconcile raw ReportPortal API facts against the scenario oracle.
  refresh  — Generate a new UAT generation, independently verify it, and optionally update K8s
             ConfigMaps on temporary isolated candidate & baseline comparison deployments sequentially
             (non-atomic helper; never touches formal `/portfolio/`).

Safety invariants:
  - Writes ONLY to allowlisted synthetic projects (`qi-craft-clearing`, `qi-craft-risk`,
    `qi-craft-connectivity`) defined in `config/qi-craft-scenario.json`.
  - NEVER modifies `clearing`, `risk`, `trading`, `superadmin_personal`, `qi-fte-poc`,
    `default_personal`, `nick_personal`, or stable `/portfolio/` deployment/ConfigMap.
  - NEVER deletes launches automatically; NEVER prints or writes credentials/tokens.
  - Serializes concurrent writes to the same generation via advisory file lock.
"""
from __future__ import annotations

import argparse
import base64
import concurrent.futures
import fcntl
import hashlib
import http.client
import json
import os
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG_PATH = REPO_ROOT / "config" / "qi-craft-scenario.json"
DEFAULT_MANIFEST_PATH = REPO_ROOT / "output" / "qi-craft-implementation" / "scenario_dataset_manifest.json"
SHANGHAI_TZ = ZoneInfo("Asia/Shanghai")

# Synthetic business case templates — NEVER real production or HKEX records.
CCD_SUITES = [
    ("Netting & Obligation Engine", "Netting & Obligation"),
    ("Cutoff & Batch Ingestion", "Cutoff & Batch"),
    ("Clearing Gateway & Automation", "Clearing Gateway"),
    ("Fee Precision & Rounding", "Fee & Rounding"),
    ("Diagnostic & Settlement Ops", "Settlement Ops"),
]

LONG_PREFIX = (
    "Reconcile continuous net settlement obligation under multi-tier collateral haircut schedule "
    "across synthetic clearing participant sub-ledgers"
)

CASE_A_TCID = "ccd::reconcile::obligation-current-day-omnibus-hkd"
CASE_B_TCID = "ccd::reconcile::obligation-prior-day-segregated-hkd"
CASE_C_TCID = "ccd::diagnostics::missing-payload-trace-c"
LONG_EVIDENCE_TCID = "ccd::rounding::fx-half-up-long-trace"
UNREACHABLE_REF_TCID = "ccd::rounding::external-adapter-unreachable-ref"
SHARED_ASSERTION_HEADLINE = (
    "AssertionError: Net settlement obligation reconciliation delta exceeded tolerance (0.01 HKD)"
)


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(microsecond=0)


def parse_iso_utc(raw: Optional[str]) -> datetime:
    if not raw or raw.lower() == "now":
        return utc_now()
    s = raw.strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(microsecond=0)


def fmt_iso_utc(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def unix_ms(dt: datetime) -> str:
    return str(int(round(dt.timestamp() * 1000)))


def business_date_shanghai(dt: datetime) -> str:
    return dt.astimezone(SHANGHAI_TZ).strftime("%Y-%m-%d")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    return sha256_bytes(path.read_bytes())


def git_head_sha() -> str:
    try:
        return subprocess.check_output(
            ["git", "-C", str(REPO_ROOT), "rev-parse", "HEAD"], text=True, stderr=subprocess.DEVNULL
        ).strip()
    except Exception:
        return "unknown"


def is_local_host(endpoint: str) -> bool:
    host = (urllib.parse.urlparse(endpoint).hostname or "").lower()
    return host in ("localhost", "127.0.0.1", "::1") or host.endswith(".localhost")


def resolve_bearer_token(endpoint: str, timeout_seconds: int = 15) -> str:
    """Resolve RP Bearer token strictly from process environment; never hardcoded or printed."""
    api_key = (os.environ.get("RP_API_KEY") or os.environ.get("RP_TOKEN") or "").strip()
    if api_key:
        return api_key
    user = (os.environ.get("RP_USERNAME") or os.environ.get("RP_USER") or os.environ.get("RP_UI_USER") or "").strip()
    password = (os.environ.get("RP_PASSWORD") or os.environ.get("RP_PASS") or os.environ.get("RP_UI_PASS") or "").strip()
    if user and password:
        opener = (
            urllib.request.build_opener(urllib.request.ProxyHandler({}))
            if is_local_host(endpoint)
            else urllib.request.build_opener()
        )
        form = urllib.parse.urlencode({"grant_type": "password", "username": user, "password": password}).encode("utf-8")
        basic = base64.b64encode(b"ui:uiman").decode("ascii")
        req = urllib.request.Request(
            f"{endpoint.rstrip('/')}/uat/sso/oauth/token",
            data=form,
            method="POST",
            headers={
                "Authorization": f"Basic {basic}",
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
        )
        with opener.open(req, timeout=timeout_seconds) as resp:
            tok = json.loads(resp.read().decode("utf-8")).get("access_token")
            if tok:
                return str(tok)
    raise RuntimeError(
        "Missing ReportPortal credentials. Export RP_API_KEY (recommended) or RP_USER + RP_PASS before running."
    )


class RpApiError(RuntimeError):
    def __init__(self, status: int, message: str, path: str = "") -> None:
        self.status = status
        self.path = path
        super().__init__(f"ReportPortal API HTTP {status} on {path}: {message}")


class KeepAliveRpClient:
    """Thread-safe HTTP/1.1 keep-alive ReportPortal 5.15.6 REST client."""

    def __init__(self, endpoint: str, token: str, api_base_path: str = "/api/v1", timeout_seconds: int = 30) -> None:
        self.endpoint = endpoint.rstrip("/")
        parsed = urllib.parse.urlparse(self.endpoint)
        self._scheme = (parsed.scheme or "http").lower()
        self._host = parsed.hostname or "localhost"
        self._port = parsed.port or (443 if self._scheme == "https" else 80)
        self._host_header = parsed.netloc
        self._token = token
        self.api_base_path = api_base_path.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self._local = threading.local()

    def _conn(self) -> http.client.HTTPConnection:
        conn = getattr(self._local, "conn", None)
        if conn is None:
            cls = http.client.HTTPSConnection if self._scheme == "https" else http.client.HTTPConnection
            conn = cls(self._host, self._port, timeout=self.timeout_seconds)
            self._local.conn = conn
        return conn

    def _reset_conn(self) -> None:
        conn = getattr(self._local, "conn", None)
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass
            self._local.conn = None

    def request(
        self,
        method: str,
        path: str,
        *,
        body: Optional[Dict[str, Any]] = None,
        allow_statuses: Sequence[int] = (),
        retries: int = 4,
    ) -> Tuple[int, Any]:
        payload = json.dumps(body).encode("utf-8") if body is not None else None
        headers = {
            "Host": self._host_header,
            "Authorization": f"Bearer {self._token}",
            "Accept": "application/json",
            "Connection": "keep-alive",
        }
        if payload is not None:
            headers["Content-Type"] = "application/json"
            headers["Content-Length"] = str(len(payload))

        last_err: Optional[Exception] = None
        for attempt in range(1, retries + 1):
            try:
                conn = self._conn()
                conn.request(method, path, body=payload, headers=headers)
                resp = conn.getresponse()
                raw = resp.read().decode("utf-8", errors="replace").strip()
                status = resp.status
                parsed = json.loads(raw) if raw and (raw.startswith("{") or raw.startswith("[")) else raw
                if status in allow_statuses or (200 <= status < 300):
                    return status, parsed
                if status in (429, 502, 503, 504) and attempt < retries:
                    self._reset_conn()
                    time.sleep(0.35 * attempt)
                    last_err = RpApiError(status, str(raw)[:300], path=path)
                    continue
                raise RpApiError(status, str(raw)[:300], path=path)
            except (http.client.HTTPException, OSError, TimeoutError) as exc:
                self._reset_conn()
                last_err = RpApiError(0, str(exc), path=path)
                if attempt < retries:
                    time.sleep(0.35 * attempt)
                    continue
                raise last_err from None
        if last_err:
            raise last_err
        return 0, None

    def get_current_user(self) -> Dict[str, Any]:
        _, data = self.request("GET", "/api/users")
        return data

    def get_project(self, project: str) -> Optional[Dict[str, Any]]:
        st, data = self.request("GET", f"{self.api_base_path}/project/{urllib.parse.quote(project, safe='')}", allow_statuses=(404,))
        return data if st == 200 else None

    def create_project(self, project: str) -> Dict[str, Any]:
        st, data = self.request(
            "POST",
            f"{self.api_base_path}/project",
            body={"entryType": "INTERNAL", "projectName": project},
            allow_statuses=(409,),
        )
        return data if isinstance(data, dict) else {"status": st}

    def assign_user_to_project(self, project: str, username: str, project_role: str = "PROJECT_MANAGER") -> None:
        self.request(
            "PUT",
            f"{self.api_base_path}/project/{urllib.parse.quote(project, safe='')}/assign",
            body={"userNames": {username: project_role}},
            allow_statuses=(409, 422),
        )

    def disable_auto_analyzer(self, project: str) -> None:
        """Disable RP background Auto-Analyzer on synthetic project so TI items stay deterministically TI."""
        self.request(
            "PUT",
            f"{self.api_base_path}/project/{urllib.parse.quote(project, safe='')}",
            body={"configuration": {"attributes": {"analyzer.isAutoAnalyzerEnabled": "false"}}},
            allow_statuses=(200, 204),
        )

    def find_launches_by_attr(self, project: str, key: str, value: str, *, mode: str = "DEFAULT") -> List[Dict[str, Any]]:
        proj_q = urllib.parse.quote(project, safe="")
        comp = urllib.parse.quote(f"{key}:{value}", safe="")
        suffix = "launch/mode" if mode.upper() == "DEBUG" else "launch"
        _, resp = self.request(
            "GET",
            f"{self.api_base_path}/{proj_q}/{suffix}?filter.has.compositeAttribute={comp}&page.size=100&page.sort=startTime,DESC",
        )
        rows = (resp or {}).get("content") or []
        return [
            r
            for r in rows
            if any(a.get("key") == key and a.get("value") == value for a in (r.get("attributes") or []))
        ]

    def get_launch_by_uuid(self, project: str, launch_uuid: str) -> Optional[Dict[str, Any]]:
        st, data = self.request(
            "GET",
            f"{self.api_base_path}/{urllib.parse.quote(project, safe='')}/launch/uuid/{urllib.parse.quote(launch_uuid, safe='')}",
            allow_statuses=(404,),
        )
        return data if st == 200 else None

    def get_launch_by_id(self, project: str, launch_id: int) -> Dict[str, Any]:
        _, data = self.request("GET", f"{self.api_base_path}/{urllib.parse.quote(project, safe='')}/launch/{launch_id}")
        return data

    def start_launch(
        self,
        project: str,
        *,
        name: str,
        start_time: datetime,
        description: str,
        attributes: List[Dict[str, str]],
        mode: str,
        launch_uuid: str,
    ) -> str:
        proj_q = urllib.parse.quote(project, safe="")
        payload = {
            "name": name,
            "startTime": unix_ms(start_time),
            "description": description,
            "attributes": attributes,
            "mode": mode,
            "rerun": False,
            "uuid": launch_uuid,
        }
        try:
            _, resp = self.request("POST", f"{self.api_base_path}/{proj_q}/launch", body=payload)
            return str((resp or {}).get("id") or launch_uuid)
        except RpApiError:
            # Ambiguous create response guard: look up by UUID before deciding to fail/retry.
            existing = self.get_launch_by_uuid(project, launch_uuid)
            if existing:
                return str(existing.get("uuid") or launch_uuid)
            raise

    def finish_launch(self, project: str, launch_uuid: str, *, end_time: datetime, status: str) -> Dict[str, Any]:
        proj_q = urllib.parse.quote(project, safe="")
        uuid_q = urllib.parse.quote(launch_uuid, safe="")
        _, resp = self.request(
            "PUT",
            f"{self.api_base_path}/{proj_q}/launch/{uuid_q}/finish",
            body={"endTime": unix_ms(end_time), "status": status.lower()},
        )
        return resp if isinstance(resp, dict) else {}

    def start_item(
        self,
        project: str,
        *,
        name: str,
        start_time: datetime,
        item_type: str,
        launch_uuid: str,
        item_uuid: str,
        has_stats: bool = True,
        parent_uuid: Optional[str] = None,
        code_ref: Optional[str] = None,
        attributes: Optional[List[Dict[str, str]]] = None,
        parameters: Optional[List[Dict[str, str]]] = None,
        retry: bool = False,
        test_case_id: Optional[str] = None,
        unique_id: Optional[str] = None,
        description: Optional[str] = None,
    ) -> str:
        proj_q = urllib.parse.quote(project, safe="")
        path = (
            f"{self.api_base_path}/{proj_q}/item/{urllib.parse.quote(parent_uuid, safe='')}"
            if parent_uuid
            else f"{self.api_base_path}/{proj_q}/item"
        )
        payload: Dict[str, Any] = {
            "name": name,
            "startTime": unix_ms(start_time),
            "type": item_type.upper(),
            "launchUuid": launch_uuid,
            "hasStats": has_stats,
            "retry": bool(retry),
            "uuid": item_uuid,
        }
        if parent_uuid:
            payload["parentUuid"] = parent_uuid
        if code_ref:
            payload["codeRef"] = code_ref
        if attributes:
            payload["attributes"] = attributes
        if parameters:
            payload["parameters"] = parameters
        if test_case_id:
            payload["testCaseId"] = test_case_id
        if unique_id:
            payload["uniqueId"] = unique_id
        if description:
            payload["description"] = description
        _, resp = self.request("POST", path, body=payload)
        return str((resp or {}).get("id") or item_uuid)

    def finish_item(
        self,
        project: str,
        item_uuid: str,
        *,
        launch_uuid: str,
        end_time: datetime,
        status: str,
        defect_code: Optional[str] = None,
        defect_comment: Optional[str] = None,
    ) -> Dict[str, Any]:
        proj_q = urllib.parse.quote(project, safe="")
        uuid_q = urllib.parse.quote(item_uuid, safe="")
        payload: Dict[str, Any] = {
            "launchUuid": launch_uuid,
            "endTime": unix_ms(end_time),
            "status": status.lower(),
        }
        if defect_code:
            payload["issue"] = {
                "issueType": defect_code,
                "comment": defect_comment or "",
                "autoAnalyzed": False,
                "ignoreAnalyzer": True,
            }
        _, resp = self.request("PUT", f"{self.api_base_path}/{proj_q}/item/{uuid_q}", body=payload)
        return resp if isinstance(resp, dict) else {}

    def post_log(
        self,
        project: str,
        *,
        launch_uuid: str,
        item_uuid: str,
        log_time: datetime,
        message: str,
        level: str = "error",
    ) -> None:
        proj_q = urllib.parse.quote(project, safe="")
        self.request(
            "POST",
            f"{self.api_base_path}/{proj_q}/log",
            body={
                "launchUuid": launch_uuid,
                "itemUuid": item_uuid,
                "time": unix_ms(log_time),
                "message": message,
                "level": level.lower(),
            },
        )

    def list_launch_items_all(self, project: str, launch_id: int, page_size: int = 300) -> List[Dict[str, Any]]:
        proj_q = urllib.parse.quote(project, safe="")
        out: List[Dict[str, Any]] = []
        page = 1
        while True:
            _, resp = self.request(
                "GET",
                f"{self.api_base_path}/{proj_q}/item?filter.eq.launchId={launch_id}&page.size={page_size}&page.page={page}",
            )
            content = (resp or {}).get("content") or []
            out.extend(content)
            pinfo = (resp or {}).get("page") or {}
            total_pages = int(pinfo.get("totalPages") or 1)
            if page >= total_pages or not content:
                break
            page += 1
        return out

    def list_item_logs(self, project: str, item_id: int) -> List[Dict[str, Any]]:
        proj_q = urllib.parse.quote(project, safe="")
        _, resp = self.request(
            "GET",
            f"{self.api_base_path}/{proj_q}/log?filter.eq.item={item_id}&page.size=50&page.sort=logTime,ASC",
        )
        return (resp or {}).get("content") or []


@dataclass
class PlannedCase:
    suite_idx: int
    test_case_id: str
    name: str
    status: str  # PASSED, FAILED, INTERRUPTED
    defect_code: Optional[str] = None
    defect_comment: Optional[str] = None
    code_ref: Optional[str] = None
    attributes: List[Dict[str, str]] = field(default_factory=list)
    parameters: List[Dict[str, str]] = field(default_factory=list)
    duration_ms: int = 800
    logs: List[Tuple[str, str]] = field(default_factory=list)  # (level, message)
    retry_first_attempt_failed: bool = False
    family: str = "baseline"
    special_tag: Optional[str] = None


@dataclass
class PlannedLaunch:
    project: str
    stream_id: str
    stream_attr: str
    env_attr: str
    run_tag: str
    launch_name: str
    run_type: str
    mode: str
    scope: str
    cycle: str
    start_time: datetime
    end_time: datetime
    expected_status: str  # PASSED, FAILED, INTERRUPTED
    suites: List[Tuple[str, str]]  # (suite_name, component)
    cases: List[PlannedCase]
    include_non_stat_step: bool = False


def build_long_rounding_stack(bdate: str) -> str:
    lines = [
        f"SyntheticPrecisionError: Half-up vs half-even fee aggregation drift exceeded 0.0001 HKD (synthetic fixture rule, bdate={bdate})",
        "  rule_ref: fixtures/synthetic/clearing/ccd_rounding_precision.feature:10 (synthetic rule — NOT real HKEX schedule)",
        "  input_legs: 14 synthetic multi-currency clearing fee legs [HKD, USD, CNH]",
        "  expected_sum_4dp_half_up  = 18429.4625 HKD",
        "  observed_sum_2dp_half_even = 18429.4100 HKD",
        "  computed_delta             = -0.0525 HKD (tolerance: +-0.0001 HKD)",
        "",
        "Intermediate leg breakdown (synthetic values):",
    ]
    for leg in range(1, 25):
        exp_v = round(700.125 + leg * 13.4375, 4)
        obs_v = round(exp_v - 0.0022, 4)
        lines.append(
            f"  leg[{leg:02d}] synth_instr=EQ-SYN-{1000+leg} ccy={'HKD' if leg % 3 else 'USD'} "
            f"expected_4dp={exp_v:.4f} observed_2dp={obs_v:.4f} diff={obs_v - exp_v:+.4f}"
        )
    lines.append("")
    lines.append("Synthetic stack trace:")
    for frame in range(1, 28):
        lines.append(
            f"  at synthetic.clearing.fee.RoundingAggregator.stage_{frame:02d}"
            f"(fixtures/synthetic/clearing/ccd_rounding_precision.feature:{10 + frame})"
        )
    return "\n".join(lines)


def build_ccd_cases(run_tag: str, bdate: str) -> List[PlannedCase]:
    """
    Build exact 2,000 stable logical cases for `ccd-regression-sit`:
      - r1 (baseline -3d): 40 failed (indices 1..40), 1960 passed (98.0%)
      - r2 (baseline -2d): 45 failed (indices 1..45), 1955 passed (97.75%)
      - r3 (selected baseline -1d): 50 failed (indices 1..50: 20 pb, 15 ab, 10 si, 5 ti), 1950 passed (97.5%)
      - r4 (selected current): 250 failed (indices 1..250: 20 pb, 15 ab, 10 si, 205 ti), 1750 passed (87.5%, -10.0 pp)
    Includes:
      - 5 coherent business failure families across indices 1..250
      - Designated Case A (idx 210), Case B (idx 211), Case C (idx 245)
      - Long-name & long-evidence sample (idx 230, ~310-char name + ~60-line ~4.5KB log)
      - Unreachable synthetic codeRef sample (idx 231)
      - 2 retry-recovered passed cases (idx 251, 252) & 2 retry-exhausted failed cases (idx 125, 126)
      - Long-name TI failures on later pages for 25/100 pagination roundtrip (S04 / ER-01)
    """
    fail_cutoff = {"r1": 40, "r2": 45, "r3": 50, "r4": 250}[run_tag]
    cases: List[PlannedCase] = []

    for idx in range(1, 2001):
        # Assign family / suite deterministically by index so stable identity holds across all 4 runs.
        if idx <= 60:
            suite_idx = 0
            family = "business_reconciliation"
            comp = "Netting & Obligation"
            prio = "p0" if idx <= 20 else "p1"
        elif idx <= 115:
            suite_idx = 1
            family = "input_batch_selection"
            comp = "Cutoff & Batch"
            prio = "p0" if idx <= 80 else "p1"
        elif idx <= 170:
            suite_idx = 2
            family = "automation_infra_symptom"
            comp = "Clearing Gateway"
            prio = "p1"
        elif idx <= 215:
            suite_idx = 3
            family = "precision_rounding"
            comp = "Fee & Rounding"
            prio = "p1"
        elif idx <= 250:
            suite_idx = 4
            family = "insufficient_evidence"
            comp = "Settlement Ops"
            prio = "p2"
        else:
            suite_idx = (idx - 1) % 5
            family = "stable_passing"
            comp = CCD_SUITES[suite_idx][1]
            prio = "p2"

        # Default stable identity (NO timestamps, NO cycle, NO generation, NO calendar date!)
        tcid = f"ccd::case-{idx:04d}"
        name = f"CCD-SYN-{idx:04d} Verify synthetic clearing check #{idx:04d} for {comp} [current-day-input]"
        code_ref = f"fixtures/synthetic/clearing/ccd_netting_reconcile.feature:{25 + (idx % 90)}"
        params = [{"key": "inputVariant", "value": "current-day-input"}, {"key": "book", "value": f"SYN-BK-{(idx % 12) + 1:02d}"}]
        special_tag: Optional[str] = None
        duration_ms = 650 + (idx % 17) * 90

        # Long-name cluster for S04 later-page origins (indices 185..250 -> TI failures with long unique tails)
        if 185 <= idx <= 250 and idx not in (210, 211, 230, 231, 245):
            name = (
                f"{LONG_PREFIX} :: batch-leg-{idx:04d} "
                f"[variant=current-day-input | acct=omnibus-{idx:03d} | ccy=HKD | tier=T{(idx % 4)+1}]"
            )

        # Designated Special Samples (S05 / S06 / UAT-04)
        if idx == 210:
            suite_idx = 0
            comp = "Netting & Obligation"
            family = "business_reconciliation"
            prio = "p0"
            tcid = CASE_A_TCID
            name = f"{LONG_PREFIX} [current-day-input | omnibus-seg | HKD-T0-RTGS | case-A]"
            code_ref = "fixtures/synthetic/clearing/ccd_netting_reconcile.feature:142"
            params = [
                {"key": "inputVariant", "value": "current-day-input"},
                {"key": "accountType", "value": "omnibus-seg"},
                {"key": "currency", "value": "HKD"},
            ]
            special_tag = "S06_CASE_A"
            duration_ms = 2450
        elif idx == 211:
            suite_idx = 1
            comp = "Cutoff & Batch"
            family = "input_batch_selection"
            prio = "p0"
            tcid = CASE_B_TCID
            name = f"{LONG_PREFIX} [prior-day-input | segregated-sub | HKD-T0-RTGS | case-B]"
            code_ref = "fixtures/synthetic/clearing/ccd_cutoff_loader.feature:142"
            params = [
                {"key": "inputVariant", "value": "prior-day-input"},
                {"key": "accountType", "value": "segregated-sub"},
                {"key": "currency", "value": "HKD"},
            ]
            special_tag = "S06_CASE_B"
            duration_ms = 1820
        elif idx == 230:
            suite_idx = 3
            comp = "Fee & Rounding"
            family = "precision_rounding"
            prio = "p1"
            tcid = LONG_EVIDENCE_TCID
            name = (
                f"{LONG_PREFIX} :: synthetic multi-currency clearing fee half-up vs half-even "
                f"intermediate 4dp-to-2dp rounding drift verification across HKD/USD/CNH participant legs "
                f"[current-day-input | fee-tier-institutional | settlement-window-eod | S05-long-sample]"
            )
            code_ref = "fixtures/synthetic/clearing/ccd_rounding_precision.feature:10"
            params = [
                {"key": "inputVariant", "value": "current-day-input"},
                {"key": "roundingRule", "value": "synthetic-half-up-4dp"},
            ]
            special_tag = "S05_LONG_EVIDENCE"
            duration_ms = 3920
        elif idx == 231:
            suite_idx = 3
            comp = "Fee & Rounding"
            family = "precision_rounding"
            prio = "p1"
            tcid = UNREACHABLE_REF_TCID
            name = (
                f"{LONG_PREFIX} :: external synthetic settlement adapter schema check "
                f"[current-day-input | unreachable-source-ref | S05-degrade-sample]"
            )
            code_ref = "synthetic-unreachable://clearing/external_settlement_adapter.rb:412"
            params = [{"key": "inputVariant", "value": "current-day-input"}, {"key": "adapter", "value": "synthetic-ext"}]
            special_tag = "S05_UNREACHABLE_REF"
            duration_ms = 1410
        elif idx == 245:
            suite_idx = 4
            comp = "Settlement Ops"
            family = "insufficient_evidence"
            prio = "p2"
            tcid = CASE_C_TCID
            name = f"{LONG_PREFIX} [current-day-input | minimal-trace | HKD-T0-RTGS | case-C-insufficient-evidence]"
            code_ref = None  # Deliberately absent source location to demonstrate incomplete evidence
            params = [{"key": "inputVariant", "value": "current-day-input"}, {"key": "traceCapture", "value": "missing"}]
            special_tag = "S06_CASE_C"
            duration_ms = 980

        is_failed = idx <= fail_cutoff
        status = "FAILED" if is_failed else "PASSED"

        # Exact defect code assignment:
        #   r1 (40): 1..15 pb, 16..30 ab, 31..40 si
        #   r2 (45): 1..18 pb, 19..33 ab, 34..45 si
        #   r3 (50): 1..20 pb, 21..35 ab, 36..45 si, 46..50 ti
        #   r4 (250): 1..20 pb (persistent), 21..35 ab (persistent), 36..45 si (persistent), 46..250 ti (205 TI!)
        defect_code: Optional[str] = None
        defect_comment: Optional[str] = None
        if is_failed:
            if run_tag == "r1":
                defect_code = "pb001" if idx <= 15 else ("ab001" if idx <= 30 else "si001")
            elif run_tag == "r2":
                defect_code = "pb001" if idx <= 18 else ("ab001" if idx <= 33 else "si001")
            else:
                if idx <= 20:
                    defect_code = "pb001"
                elif idx <= 35:
                    defect_code = "ab001"
                elif idx <= 45:
                    defect_code = "si001"
                else:
                    defect_code = "ti001"
            defect_comment = {
                "pb001": "[Synthetic manual triage: PB] Persistent synthetic reconciliation mismatch across runs",
                "ab001": "[Synthetic manual triage: AB] Synthetic harness timeout/locator symptom under review",
                "si001": "[Synthetic manual triage: SI] Synthetic sandbox downstream HTTP 503 during run",
                "ti001": "Pending QA triage (synthetic uninvestigated failure — not RP auto-analyzed)",
            }[defect_code]

        # Retries on r4 only (2 retry-exhausted failures at idx 125..126; 2 retry-recovered passes at idx 251..252)
        retry_first = run_tag == "r4" and idx in (125, 126, 251, 252)

        logs: List[Tuple[str, str]] = []
        if is_failed:
            if idx == 210:
                logs = [
                    (
                        "info",
                        f"[Synthetic Case A] input_file=batch_current_day_input.csv bdate={bdate} account=omnibus-seg "
                        "gross_credit=25000000.00 gross_debit=10250000.00 raw_net=14750000.00 "
                        "expected_haircut=500000.00 (3.3898%) applied_haircut=531500.00 (3.6034%)",
                    ),
                    (
                        "error",
                        f"{SHARED_ASSERTION_HEADLINE}\n"
                        "  case_key: ccd::reconcile::obligation-current-day-omnibus-hkd (Case A)\n"
                        "  source_ref: fixtures/synthetic/clearing/ccd_netting_reconcile.feature:142\n"
                        "  input_batch: batch_current_day_input.csv (current-day-input)\n"
                        "  formula: expected_net = 25,000,000.00 - 10,250,000.00 - 500,000.00 = 14,250,000.00 HKD\n"
                        "  observed_net = 14,218,500.00 HKD (applied haircut=531,500.00 HKD)\n"
                        "  delta = -31,500.00 HKD (exceeds +-0.01 HKD tolerance)\n"
                        "  note: Synthetic haircut schedule calculation discrepancy; verify tier-B rate table.",
                    ),
                ]
            elif idx == 211:
                logs = [
                    (
                        "info",
                        f"[Synthetic Case B] input_file=batch_prior_day_stale_cutoff.csv bdate={bdate} account=segregated-sub "
                        "expected_cutoff_tag=CURRENT_DAY_T0 loaded_cutoff_tag=PRIOR_DAY_T_MINUS_1 "
                        "expected_net=14250000.00 observed_net=13890000.00",
                    ),
                    (
                        "error",
                        f"{SHARED_ASSERTION_HEADLINE}\n"
                        "  case_key: ccd::reconcile::obligation-prior-day-segregated-hkd (Case B)\n"
                        "  source_ref: fixtures/synthetic/clearing/ccd_cutoff_loader.feature:142\n"
                        "  input_batch: batch_prior_day_stale_cutoff.csv (prior-day-input — stale snapshot loaded!)\n"
                        "  expected_net = 14,250,000.00 HKD (from current-day T+0 batch)\n"
                        "  observed_net = 13,890,000.00 HKD (from prior-day cutoff batch)\n"
                        "  delta = -360,000.00 HKD (exceeds +-0.01 HKD tolerance)\n"
                        "  note: Same top-level assertion headline as Case A, but distinct file/input/cutoff cause.",
                    ),
                ]
            elif idx == 230:
                logs = [("error", build_long_rounding_stack(bdate))]
            elif idx == 231:
                logs = [
                    (
                        "error",
                        f"SyntheticSchemaMismatch: Unreachable synthetic external adapter ref (bdate={bdate})\n"
                        "  declared_code_ref: synthetic-unreachable://clearing/external_settlement_adapter.rb:412\n"
                        "  expected_field: settlementFinalityCode=FINL\n"
                        "  observed_field: settlementFinalityCode=PEND\n"
                        "  note: Synthetic external source URI is intentionally unreachable; UI degrades cleanly without forging links.",
                    )
                ]
            elif idx == 245:
                logs = [
                    (
                        "error",
                        "Step failed: synthetic settlement verification returned status=FAILED "
                        "(downstream payload snapshot and calculation trace were not captured; "
                        "available evidence is insufficient to confirm root cause).",
                    )
                ]
            elif family == "business_reconciliation":
                gross_c = 1_000_000 + idx * 12_500
                gross_d = 400_000 + idx * 4_500
                haircut = 20_000 + idx * 100
                exp_net = gross_c - gross_d - haircut
                drift = 250 + (idx % 9) * 50
                obs_net = exp_net - drift
                logs = [
                    (
                        "error",
                        f"AssertionError: Synthetic netting obligation delta ({bdate}) on book SYN-BK-{(idx % 12)+1:02d}\n"
                        f"  gross_credit={gross_c:.2f} gross_debit={gross_d:.2f} haircut={haircut:.2f}\n"
                        f"  expected_net={exp_net:.2f} observed_net={obs_net:.2f} diff={obs_net - exp_net:+.2f} HKD",
                    )
                ]
            elif family == "input_batch_selection":
                logs = [
                    (
                        "error",
                        f"BatchSelectionMismatch: Expected current-day synthetic snapshot for bdate={bdate}, "
                        f"loaded batch_lag_seq={idx:04d} (expected_rows=1200, observed_rows={1180 - (idx % 15)})",
                    )
                ]
            elif family == "automation_infra_symptom":
                logs = [
                    (
                        "error",
                        f"TimeoutError: Synthetic gateway response exceeded 5000ms on endpoint /synthetic/clearing/leg/{idx:04d} "
                        f"(attempt={'2/2 retry-exhausted' if retry_first else '1/1'}; timeout symptom alone does not prove infra root cause)",
                    )
                ]
            elif family == "precision_rounding":
                logs = [
                    (
                        "error",
                        f"SyntheticPrecisionError: Half-up vs half-even 4dp/2dp rounding delta={-(0.0025 + (idx % 7)*0.001):.4f} HKD "
                        f"(synthetic fixture rule, bdate={bdate})",
                    )
                ]
            else:
                logs = [
                    (
                        "error",
                        f"IncompleteTraceFailure: Synthetic verification failed at step #{idx:04d} without captured payload "
                        "(insufficient evidence; requires manual log follow-up).",
                    )
                ]

        attrs = [
            {"key": "component", "value": comp},
            {"key": "priority", "value": prio},
            {"key": "family", "value": family},
            {"key": "layer", "value": "api" if idx % 2 else "batch"},
        ]
        if special_tag:
            attrs.append({"key": "scenario_sample", "value": special_tag})

        cases.append(
            PlannedCase(
                suite_idx=suite_idx,
                test_case_id=tcid,
                name=name,
                status=status,
                defect_code=defect_code,
                defect_comment=defect_comment,
                code_ref=code_ref,
                attributes=attrs,
                parameters=params,
                duration_ms=duration_ms,
                logs=logs,
                retry_first_attempt_failed=retry_first,
                family=family,
                special_tag=special_tag,
            )
        )
    return cases


def build_small_cases(
    prefix: str,
    suite_comp: str,
    total: int,
    failed_indices: Sequence[int],
    defect_map: Dict[int, str],
    bdate: str,
    *,
    interrupted_indices: Sequence[int] = (),
    code_ref_file: str = "fixtures/synthetic/clearing/ccd_netting_reconcile.feature",
) -> List[PlannedCase]:
    failed_set = set(failed_indices)
    intr_set = set(interrupted_indices)
    out: List[PlannedCase] = []
    for idx in range(1, total + 1):
        if idx in intr_set:
            st = "INTERRUPTED"
        elif idx in failed_set:
            st = "FAILED"
        else:
            st = "PASSED"
        dcode = defect_map.get(idx) if st == "FAILED" else None
        dcomment = (
            {
                "pb001": "[Synthetic manual triage: PB] Persistent synthetic defect",
                "ab001": "[Synthetic manual triage: AB] Synthetic automation assertion drift",
                "si001": "[Synthetic manual triage: SI] Synthetic sandbox dependency failure",
                "ti001": "Pending QA triage (synthetic uninvestigated failure)",
            }.get(dcode)
            if dcode
            else None
        )
        logs: List[Tuple[str, str]] = []
        if st == "FAILED":
            logs = [
                (
                    "error",
                    f"AssertionError [{prefix}] case {idx:02d} ({bdate}): synthetic expected=100.00 observed={98.5 - (idx % 5):.2f} "
                    f"(defect={dcode or 'ti001'})",
                )
            ]
        elif st == "INTERRUPTED":
            logs = [
                (
                    "warn",
                    f"ExecutionInterrupted [{prefix}] case {idx:02d} ({bdate}): worker terminated before assertion completion "
                    "(PASSED -> INTERRUPTED must NOT be classified as persistent failure).",
                )
            ]
        out.append(
            PlannedCase(
                suite_idx=0,
                test_case_id=f"{prefix}::case-{idx:02d}",
                name=f"{prefix.upper()}-{idx:02d} Synthetic {suite_comp} verification scenario #{idx:02d}",
                status=st,
                defect_code=dcode,
                defect_comment=dcomment,
                code_ref=f"{code_ref_file}:{20 + idx}",
                attributes=[{"key": "component", "value": suite_comp}, {"key": "priority", "value": "p1"}],
                parameters=[{"key": "inputVariant", "value": "current-day-input"}],
                duration_ms=700 + idx * 45,
                logs=logs,
                family=prefix,
            )
        )
    return out


def build_scenario_plan(
    config: Dict[str, Any],
    *,
    generation: str,
    as_of: datetime,
    stream_filter: Optional[Sequence[str]] = None,
) -> List[PlannedLaunch]:
    """Build deterministic list of all launches for one generation anchored at `as_of`."""
    selected = set(stream_filter) if stream_filter else None
    launches: List[PlannedLaunch] = []

    def want(sid: str) -> bool:
        return selected is None or sid in selected

    # 1. qi-craft-clearing / ccd-regression-sit (Primary 2,000-case stream: 4 regression + 1 adhoc + 1 DEBUG)
    if want("ccd-regression-sit"):
        ccd_specs = [
            ("r1", as_of - timedelta(hours=72, minutes=20), 1200, "FAILED", "regression", "DEFAULT"),
            ("r2", as_of - timedelta(hours=48, minutes=20), 1200, "FAILED", "regression", "DEFAULT"),
            ("r3", as_of - timedelta(hours=24, minutes=20), 1200, "FAILED", "regression", "DEFAULT"),
            ("r4", as_of - timedelta(minutes=25), 1200, "FAILED", "regression", "DEFAULT"),
        ]
        for tag, end_t, dur_s, st, rtype, mode in ccd_specs:
            bdate = business_date_shanghai(end_t)
            launches.append(
                PlannedLaunch(
                    project="qi-craft-clearing",
                    stream_id="ccd-regression-sit",
                    stream_attr="ccd-regression",
                    env_attr="sit",
                    run_tag=tag,
                    launch_name=f"CCD Regression SIT [{tag}]",
                    run_type=rtype,
                    mode=mode,
                    scope="full",
                    cycle="CCD-EOD",
                    start_time=end_t - timedelta(seconds=dur_s),
                    end_time=end_t,
                    expected_status=st,
                    suites=CCD_SUITES,
                    cases=build_ccd_cases(tag, bdate),
                    include_non_stat_step=(tag == "r4"),
                )
            )
        # Plus 1 adhoc + 1 DEBUG diagnostic launch (25 cases each)
        for tag, mins_ago, rtype, mode in [("adhoc", 15, "adhoc", "DEFAULT"), ("debug", 10, "debug", "DEBUG")]:
            end_t = as_of - timedelta(minutes=mins_ago)
            bdate = business_date_shanghai(end_t)
            launches.append(
                PlannedLaunch(
                    project="qi-craft-clearing",
                    stream_id="ccd-regression-sit",
                    stream_attr="ccd-regression",
                    env_attr="sit",
                    run_tag=tag,
                    launch_name=f"CCD Regression SIT [{tag}]",
                    run_type=rtype,
                    mode=mode,
                    scope="full",
                    cycle=f"CCD-{tag.upper()}",
                    start_time=end_t - timedelta(minutes=3),
                    end_time=end_t,
                    expected_status="PASSED",
                    suites=[("CCD Diagnostic Spot Check", "Netting & Obligation")],
                    cases=build_small_cases(f"ccd-{tag}", "Netting & Obligation", 25, [], {}, bdate),
                )
            )

    # 2. qi-craft-clearing / ncd-settlement-sit (Exact golden BL062-D1: 20 baseline -> 10 matrix [8P+2F] + 2 INTERRUPTED + 8 unobserved)
    if want("ncd-settlement-sit"):
        base_end = as_of - timedelta(hours=24, minutes=30)
        launches.append(
            PlannedLaunch(
                project="qi-craft-clearing",
                stream_id="ncd-settlement-sit",
                stream_attr="ncd-settlement",
                env_attr="sit",
                run_tag="r1-base",
                launch_name="NCD Settlement SIT [baseline]",
                run_type="regression",
                mode="DEFAULT",
                scope="full",
                cycle="NCD-EOD",
                start_time=base_end - timedelta(minutes=8),
                end_time=base_end,
                expected_status="FAILED",
                suites=[("NCD DvP Settlement", "DvP Settlement")],
                cases=build_small_cases(
                    "ncd-sit",
                    "DvP Settlement",
                    20,
                    failed_indices=[19, 20],
                    defect_map={19: "pb001", 20: "ti001"},
                    bdate=business_date_shanghai(base_end),
                ),
            )
        )
        # Current INTERRUPTED: executes ONLY cases 1..12 (8 passed: 1..8, 2 failed regression: 9..10, 2 interrupted: 11..12; 13..20 unobserved!)
        intr_end = as_of - timedelta(minutes=35)
        launches.append(
            PlannedLaunch(
                project="qi-craft-clearing",
                stream_id="ncd-settlement-sit",
                stream_attr="ncd-settlement",
                env_attr="sit",
                run_tag="r2-interrupted",
                launch_name="NCD Settlement SIT [interrupted]",
                run_type="regression",
                mode="DEFAULT",
                scope="full",
                cycle="NCD-EOD",
                start_time=intr_end - timedelta(minutes=5),
                end_time=intr_end,
                expected_status="INTERRUPTED",
                suites=[("NCD DvP Settlement", "DvP Settlement")],
                cases=build_small_cases(
                    "ncd-sit",
                    "DvP Settlement",
                    12,
                    failed_indices=[9, 10],
                    interrupted_indices=[11, 12],
                    defect_map={9: "ti001", 10: "ti001"},
                    bdate=business_date_shanghai(intr_end),
                ),
            )
        )

    # 3. qi-craft-clearing / margin-validation-uat (First run, no baseline: 28/30 = 93.3%, Attention, 2 failed)
    if want("margin-validation-uat"):
        end_t = as_of - timedelta(minutes=45)
        launches.append(
            PlannedLaunch(
                project="qi-craft-clearing",
                stream_id="margin-validation-uat",
                stream_attr="margin-validation",
                env_attr="uat",
                run_tag="r1-initial",
                launch_name="Margin Validation UAT [initial]",
                run_type="regression",
                mode="DEFAULT",
                scope="full",
                cycle="MARGIN-UAT",
                start_time=end_t - timedelta(minutes=7),
                end_time=end_t,
                expected_status="FAILED",
                suites=[("Initial Margin Validation", "Margin Engine")],
                cases=build_small_cases(
                    "margin-uat",
                    "Margin Engine",
                    30,
                    failed_indices=[29, 30],
                    defect_map={29: "pb001", 30: "ti001"},
                    bdate=business_date_shanghai(end_t),
                ),
            )
        )

    # 4. qi-craft-risk / var-validation-sit (Zero change 0.0 pp with 2/25 failures across r1, r2 baseline, r3 current)
    if want("var-validation-sit"):
        for tag, end_t in [
            ("r1", as_of - timedelta(hours=48, minutes=30)),
            ("r2-base", as_of - timedelta(hours=24, minutes=30)),
            ("r3-curr", as_of - timedelta(minutes=30)),
        ]:
            launches.append(
                PlannedLaunch(
                    project="qi-craft-risk",
                    stream_id="var-validation-sit",
                    stream_attr="var-validation",
                    env_attr="sit",
                    run_tag=tag,
                    launch_name=f"VaR Validation SIT [{tag}]",
                    run_type="regression",
                    mode="DEFAULT",
                    scope="full",
                    cycle="VAR-EOD",
                    start_time=end_t - timedelta(minutes=6),
                    end_time=end_t,
                    expected_status="FAILED",
                    suites=[("VaR Simulation", "Historical VaR")],
                    cases=build_small_cases(
                        "var-sit",
                        "Historical VaR",
                        25,
                        failed_indices=[24, 25],
                        defect_map={24: "pb001", 25: "ti001"},
                        bdate=business_date_shanghai(end_t),
                    ),
                )
            )

    # 5. qi-craft-risk / frtb-stress-uat (Partial recovery +12.0 pp: r1 19/25, r2 base 20/25 [80%], r3 curr 23/25 [92%])
    if want("frtb-stress-uat"):
        frtb_runs = [
            ("r1", as_of - timedelta(hours=48, minutes=32), [20, 21, 22, 23, 24, 25], {20: "pb001", 21: "pb001", 22: "ab001", 23: "ab001", 24: "si001", 25: "ti001"}),
            ("r2-base", as_of - timedelta(hours=24, minutes=32), [21, 22, 23, 24, 25], {21: "pb001", 22: "ab001", 23: "ab001", 24: "pb001", 25: "ti001"}),
            ("r3-curr", as_of - timedelta(minutes=32), [24, 25], {24: "pb001", 25: "ti001"}),
        ]
        for tag, end_t, f_idx, dmap in frtb_runs:
            launches.append(
                PlannedLaunch(
                    project="qi-craft-risk",
                    stream_id="frtb-stress-uat",
                    stream_attr="frtb-stress",
                    env_attr="uat",
                    run_tag=tag,
                    launch_name=f"FRTB Stress UAT [{tag}]",
                    run_type="regression",
                    mode="DEFAULT",
                    scope="full",
                    cycle="FRTB-STRESS",
                    start_time=end_t - timedelta(minutes=6),
                    end_time=end_t,
                    expected_status="FAILED",
                    suites=[("FRTB Stress Scenarios", "Stress Testing")],
                    cases=build_small_cases(
                        "frtb-uat",
                        "Stress Testing",
                        25,
                        failed_indices=f_idx,
                        defect_map=dmap,
                        bdate=business_date_shanghai(end_t),
                    ),
                )
            )

    # 6. qi-craft-connectivity / fix-gateway-uat (Healthy 20/20 = 100%, 0.0 pp)
    if want("fix-gateway-uat"):
        for tag, end_t in [
            ("r1", as_of - timedelta(hours=48, minutes=28)),
            ("r2-base", as_of - timedelta(hours=24, minutes=28)),
            ("r3-curr", as_of - timedelta(minutes=28)),
        ]:
            launches.append(
                PlannedLaunch(
                    project="qi-craft-connectivity",
                    stream_id="fix-gateway-uat",
                    stream_attr="fix-gateway",
                    env_attr="uat",
                    run_tag=tag,
                    launch_name=f"FIX Gateway UAT [{tag}]",
                    run_type="regression",
                    mode="DEFAULT",
                    scope="full",
                    cycle="FIX-CERT",
                    start_time=end_t - timedelta(minutes=4),
                    end_time=end_t,
                    expected_status="PASSED",
                    suites=[("FIX Session Conformance", "FIX Gateway")],
                    cases=build_small_cases("fix-uat", "FIX Gateway", 20, [], {}, business_date_shanghai(end_t)),
                )
            )

    # 7. qi-craft-connectivity / dropcopy-recon-sit (Deliberately Overdue: latest passed 20/20 at as_of - 38h > 26h!)
    if want("dropcopy-recon-sit"):
        for tag, end_t in [
            ("r1-old", as_of - timedelta(hours=62)),
            ("r2-overdue", as_of - timedelta(hours=38)),
        ]:
            launches.append(
                PlannedLaunch(
                    project="qi-craft-connectivity",
                    stream_id="dropcopy-recon-sit",
                    stream_attr="dropcopy-recon",
                    env_attr="sit",
                    run_tag=tag,
                    launch_name=f"Drop Copy Reconciliation SIT [{tag}]",
                    run_type="regression",
                    mode="DEFAULT",
                    scope="full",
                    cycle="DC-EOD",
                    start_time=end_t - timedelta(minutes=4),
                    end_time=end_t,
                    expected_status="PASSED",
                    suites=[("Drop Copy Reconciliation", "Drop Copy")],
                    cases=build_small_cases("dropcopy-sit", "Drop Copy", 20, [], {}, business_date_shanghai(end_t)),
                )
            )

    # 8. qi-craft-connectivity / order-entry-smoke-preprod (No qualified run: ONLY 1 excluded adhoc run)
    if want("order-entry-smoke-preprod"):
        end_t = as_of - timedelta(minutes=40)
        launches.append(
            PlannedLaunch(
                project="qi-craft-connectivity",
                stream_id="order-entry-smoke-preprod",
                stream_attr="order-entry-smoke",
                env_attr="preprod",
                run_tag="r1-adhoc-only",
                launch_name="Order Entry Smoke PreProd [adhoc-only]",
                run_type="adhoc",
                mode="DEFAULT",
                scope="full",
                cycle="OE-ADHOC",
                start_time=end_t - timedelta(minutes=2),
                end_time=end_t,
                expected_status="PASSED",
                suites=[("Order Entry Adhoc Probe", "Order Entry")],
                cases=build_small_cases("oe-preprod", "Order Entry", 10, [], {}, business_date_shanghai(end_t)),
            )
        )

    return launches


def compute_independent_oracle(
    config: Dict[str, Any],
    plan: List[PlannedLaunch],
    *,
    generation: str,
    as_of: datetime,
) -> Dict[str, Any]:
    """
    Independent expected business outcome oracle computed purely from scenario contract
    and simple arithmetic (NEVER invoking Dashboard BFF or frontend aggregation functions).
    """
    stream_defs = {s["id"]: s for s in config["streams"]}
    by_stream: Dict[str, List[PlannedLaunch]] = {}
    for pl in plan:
        by_stream.setdefault(pl.stream_id, []).append(pl)

    stream_oracles: Dict[str, Any] = {}
    counted_passed = 0
    counted_total = 0
    counted_streams = 0
    not_counted_streams = 0
    earliest_fresh_expiry: Optional[datetime] = None

    for sid, sdef in stream_defs.items():
        s_launches = by_stream.get(sid, [])
        if not s_launches:
            continue
        allowed = set(sdef["allowedRunTypes"])
        qualified = [
            l for l in s_launches if l.mode == "DEFAULT" and l.run_type in allowed
        ]
        qualified.sort(key=lambda l: l.end_time, reverse=True)
        excluded = [l for l in s_launches if not (l.mode == "DEFAULT" and l.run_type in allowed)]

        cadence_m = int(sdef["cadenceMinutes"])
        grace_m = int(sdef["graceMinutes"])
        crit_rate = float(sdef["criticalPassRate"])
        drop_pp_thresh = float(sdef["attentionDropPp"])

        if not qualified:
            not_counted_streams += 1
            stream_oracles[sid] = {
                "project": sdef["project"],
                "team": sdef["team"],
                "reportingBucket": "no-result",
                "counted": False,
                "health": "Unknown",
                "freshness": "missing",
                "latestTag": None,
                "baselineTag": None,
                "latestCounts": None,
                "passRate": None,
                "changePp": None,
                "excludedLaunches": len(excluded),
            }
            continue

        cur = qualified[0]
        prev = next((l for l in qualified[1:] if l.expected_status in ("PASSED", "FAILED") and len(l.cases) > 0 and l.scope == cur.scope), None)
        age_min = (as_of - cur.end_time).total_seconds() / 60.0
        freshness = "fresh" if age_min <= cadence_m else ("due" if age_min <= cadence_m + grace_m else "stale")

        cur_total = len(cur.cases)
        cur_passed = sum(1 for c in cur.cases if c.status == "PASSED")
        cur_failed = sum(1 for c in cur.cases if c.status == "FAILED")
        cur_intr = sum(1 for c in cur.cases if c.status == "INTERRUPTED")
        cur_ti = sum(1 for c in cur.cases if c.status == "FAILED" and c.defect_code == "ti001")
        cur_rate = cur_passed / cur_total if cur_total > 0 else None

        is_incomplete = cur.expected_status == "INTERRUPTED"
        if is_incomplete:
            bucket = "incomplete"
            counted = False
            health = "Critical"
            change_pp = None
            not_counted_streams += 1
        elif freshness == "stale":
            bucket = "overdue"
            counted = False
            health = "Stale"
            change_pp = None
            not_counted_streams += 1
        else:
            bucket = "counted"
            counted = True
            counted_streams += 1
            counted_passed += cur_passed
            counted_total += cur_total
            exp_dt = cur.end_time + timedelta(minutes=cadence_m + grace_m)
            if earliest_fresh_expiry is None or exp_dt < earliest_fresh_expiry:
                earliest_fresh_expiry = exp_dt
            if prev:
                p_total = len(prev.cases)
                p_passed = sum(1 for c in prev.cases if c.status == "PASSED")
                change_pp = round((cur_rate - (p_passed / p_total)) * 100.0, 3) if cur_rate is not None else None
            else:
                change_pp = None
            if cur_failed > 0:
                health = "Critical" if (cur_rate is not None and cur_rate < crit_rate) else "Attention"
            elif change_pp is not None and change_pp <= -drop_pp_thresh:
                health = "Attention"
            else:
                health = "Healthy"

        entry: Dict[str, Any] = {
            "project": sdef["project"],
            "team": sdef["team"],
            "reportingBucket": bucket,
            "counted": counted,
            "health": health,
            "freshness": freshness,
            "ageMinutesAtAnchor": round(age_min, 2),
            "naturalStaleAtUtc": fmt_iso_utc(cur.end_time + timedelta(minutes=cadence_m + grace_m)) if counted else None,
            "latestTag": cur.run_tag,
            "baselineTag": prev.run_tag if prev else None,
            "latestStatus": cur.expected_status,
            "latestCounts": {
                "total": cur_total,
                "passed": cur_passed,
                "failed": cur_failed,
                "interrupted": cur_intr,
                "ti": cur_ti,
            },
            "passRatePct": round(cur_rate * 100.0, 3) if cur_rate is not None else None,
            "changePp": change_pp,
            "officialDeltaAllowed": bool(counted and prev is not None),
            "excludedLaunches": len(excluded),
        }
        if is_incomplete and prev:
            base_ids = {c.test_case_id for c in prev.cases}
            cur_by_id = {c.test_case_id: c for c in cur.cases}
            completed_matrix = sum(1 for tid, c in cur_by_id.items() if tid in base_ids and c.status in ("PASSED", "FAILED"))
            interrupted_matched = sum(1 for tid, c in cur_by_id.items() if tid in base_ids and c.status == "INTERRUPTED")
            unobserved = len(base_ids - set(cur_by_id.keys()))
            entry["interruptedReconciliation"] = {
                "baselineScopeTotal": len(base_ids),
                "completedInMatrix": completed_matrix,
                "interruptedOutsideMatrix": interrupted_matched,
                "unobservedOutsideMatrix": unobserved,
                "conservationSum": completed_matrix + interrupted_matched + unobserved,
            }
        stream_oracles[sid] = entry

    return {
        "generation": generation,
        "asOfUtc": fmt_iso_utc(as_of),
        "totalConfiguredStreams": len(stream_oracles),
        "countedStreams": counted_streams,
        "notCountedStreams": not_counted_streams,
        "weightedCountedPassed": counted_passed,
        "weightedCountedTotal": counted_total,
        "weightedPassRatePct": round((counted_passed / counted_total) * 100.0, 3) if counted_total > 0 else None,
        "earliestFreshStreamStaleAtUtc": fmt_iso_utc(earliest_fresh_expiry) if earliest_fresh_expiry else None,
        "streams": stream_oracles,
    }


def render_streams_yaml(config: Dict[str, Any], generation: str) -> str:
    """Render standard BFF streams.yaml locked to `pf.gen: <generation>`."""
    lines = [
        f"department: {config['department']}",
        "streams:",
    ]
    for s in config["streams"]:
        lines.append(f"- id: {s['id']}")
        lines.append(f"  project: {s['project']}")
        lines.append(f"  team: {s['team']}")
        lines.append(f"  name: {s['name']}")
        lines.append(f"  environment: {s['environment']}")
        lines.append(f"  description: {json.dumps(s['description'])}")
        lines.append("  match:")
        for mk, mv in sorted(s["match"].items()):
            lines.append(f"    {mk}: {mv}")
        lines.append(f"    pf.gen: {generation}")
        lines.append("  allowedRunTypes:")
        for rt in s["allowedRunTypes"]:
            lines.append(f"  - {rt}")
        lines.append(f"  scopeKey: {config['governanceDefaults']['scopeKey']}")
        lines.append(f"  cadenceMinutes: {s['cadenceMinutes']}")
        lines.append(f"  graceMinutes: {s['graceMinutes']}")
        lines.append(f"  criticalPassRate: {s['criticalPassRate']}")
        lines.append(f"  attentionDropPp: {s['attentionDropPp']}")
        lines.append(f"  scopeTolerance: {s['scopeTolerance']}")
    return "\n".join(lines) + "\n"


def ingest_case(
    client: KeepAliveRpClient,
    project: str,
    launch_uuid: str,
    suite_uuid: str,
    case: PlannedCase,
    item_start: datetime,
) -> Dict[str, Any]:
    item_end = item_start + timedelta(milliseconds=case.duration_ms)
    unique_id = f"uid::{case.test_case_id}"

    # Native retry: emit failed first attempt, then retry=True second attempt under same suite & uniqueId.
    if case.retry_first_attempt_failed:
        first_uuid = str(uuid.uuid4())
        first_end = item_start + timedelta(milliseconds=max(200, case.duration_ms // 2))
        client.start_item(
            project,
            name=case.name,
            start_time=item_start,
            item_type="STEP",
            launch_uuid=launch_uuid,
            item_uuid=first_uuid,
            has_stats=True,
            parent_uuid=suite_uuid,
            code_ref=case.code_ref,
            attributes=case.attributes,
            parameters=case.parameters,
            retry=False,
            test_case_id=case.test_case_id,
            unique_id=unique_id,
        )
        client.post_log(
            project,
            launch_uuid=launch_uuid,
            item_uuid=first_uuid,
            log_time=first_end,
            message=f"RetryAttempt1Failure [{case.test_case_id}]: transient synthetic timeout before retry",
            level="error",
        )
        client.finish_item(
            project,
            first_uuid,
            launch_uuid=launch_uuid,
            end_time=first_end,
            status="FAILED",
        )
        item_start = first_end + timedelta(milliseconds=50)
        item_end = item_start + timedelta(milliseconds=case.duration_ms)

    item_uuid = str(uuid.uuid4())
    client.start_item(
        project,
        name=case.name,
        start_time=item_start,
        item_type="STEP",
        launch_uuid=launch_uuid,
        item_uuid=item_uuid,
        has_stats=True,
        parent_uuid=suite_uuid,
        code_ref=case.code_ref,
        attributes=case.attributes,
        parameters=case.parameters,
        retry=case.retry_first_attempt_failed,
        test_case_id=case.test_case_id,
        unique_id=unique_id,
    )
    for offset_idx, (lvl, msg_text) in enumerate(case.logs):
        client.post_log(
            project,
            launch_uuid=launch_uuid,
            item_uuid=item_uuid,
            log_time=item_end - timedelta(milliseconds=max(10, 50 - offset_idx * 10)),
            message=msg_text,
            level=lvl,
        )
    client.finish_item(
        project,
        item_uuid,
        launch_uuid=launch_uuid,
        end_time=item_end,
        status=case.status,
        defect_code=case.defect_code,
        defect_comment=case.defect_comment,
    )
    return {"testCaseId": case.test_case_id, "uuid": item_uuid, "specialTag": case.special_tag}


def wait_launch_stats_ready(
    client: KeepAliveRpClient,
    project: str,
    launch_uuid: str,
    expected_total: int,
    expected_status: str,
    timeout_s: int = 45,
) -> Dict[str, Any]:
    deadline = time.monotonic() + timeout_s
    last: Dict[str, Any] = {}
    while time.monotonic() < deadline:
        row = client.get_launch_by_uuid(project, launch_uuid)
        if row:
            last = row
            ex = ((row.get("statistics") or {}).get("executions")) or {}
            tot = int(ex.get("total") or 0)
            st = str(row.get("status") or "").upper()
            if tot == expected_total and st == expected_status.upper():
                return row
        time.sleep(0.5)
    return last


def seed_single_launch(
    client: KeepAliveRpClient,
    pl: PlannedLaunch,
    *,
    generation: str,
    workers: int,
    recover_incomplete: bool = True,
) -> Dict[str, Any]:
    slot_key = f"{generation}/{pl.stream_id}/{pl.run_tag}"
    existing = client.find_launches_by_attr(pl.project, "pf.seed_slot", slot_key, mode=pl.mode)

    # Idempotency & crash recovery check
    for row in existing:
        ex = ((row.get("statistics") or {}).get("executions")) or {}
        tot = int(ex.get("total") or 0)
        st = str(row.get("status") or "").upper()
        if st == pl.expected_status.upper() and tot == len(pl.cases):
            return {
                "project": pl.project,
                "streamId": pl.stream_id,
                "runTag": pl.run_tag,
                "slotKey": slot_key,
                "launchId": row["id"],
                "launchUuid": row["uuid"],
                "status": st,
                "startTime": row.get("startTime"),
                "endTime": row.get("endTime"),
                "statistics": row.get("statistics"),
                "reused": True,
                "recoveredOrphans": 0,
            }

    recovered = 0
    for row in existing:
        if str(row.get("status") or "").upper() == "IN_PROGRESS":
            if not recover_incomplete:
                raise RuntimeError(f"Found incomplete IN_PROGRESS launch #{row.get('id')} for slot {slot_key}")
            client.finish_launch(pl.project, row["uuid"], end_time=utc_now(), status="INTERRUPTED")
            recovered += 1

    launch_uuid = str(uuid.uuid4())
    bdate = business_date_shanghai(pl.end_time)
    attrs = [
        {"key": "pf.stream", "value": pl.stream_attr},
        {"key": "pf.env", "value": pl.env_attr},
        {"key": "pf.run_type", "value": pl.run_type},
        {"key": "pf.scope", "value": pl.scope},
        {"key": "pf.cycle", "value": pl.cycle},
        {"key": "pf.business_date", "value": bdate},
        {"key": "pf.gen", "value": generation},
        {"key": "pf.seed_source", "value": "qi-craft-closeout"},
        {"key": "pf.seed_slot", "value": slot_key},
    ]
    client.start_launch(
        pl.project,
        name=pl.launch_name,
        start_time=pl.start_time,
        description=f"Synthetic QI Craft scenario launch ({generation} / {pl.stream_id} / {pl.run_tag})",
        attributes=attrs,
        mode=pl.mode,
        launch_uuid=launch_uuid,
    )

    # Create SUITE containers (and optional non-statistical helper step on r4 to keep suites/steps/leaves distinct)
    suite_uuids: List[str] = []
    for s_idx, (sname, scomp) in enumerate(pl.suites):
        suuid = str(uuid.uuid4())
        client.start_item(
            pl.project,
            name=sname,
            start_time=pl.start_time + timedelta(milliseconds=s_idx * 10),
            item_type="SUITE",
            launch_uuid=launch_uuid,
            item_uuid=suuid,
            has_stats=True,
            attributes=[{"key": "component", "value": scomp}],
        )
        suite_uuids.append(suuid)

    if pl.include_non_stat_step and suite_uuids:
        helper_uuid = str(uuid.uuid4())
        t0 = pl.start_time + timedelta(milliseconds=50)
        client.start_item(
            pl.project,
            name="Synthetic pre-suite ledger fixture setup (non-statistical step)",
            start_time=t0,
            item_type="STEP",
            launch_uuid=launch_uuid,
            item_uuid=helper_uuid,
            has_stats=False,
            parent_uuid=suite_uuids[0],
        )
        client.finish_item(
            pl.project,
            helper_uuid,
            launch_uuid=launch_uuid,
            end_time=t0 + timedelta(milliseconds=120),
            status="PASSED",
        )

    # Ingest statistical leaf cases using bounded keep-alive worker pool
    pool_workers = min(workers, max(1, len(pl.cases)))
    t_span_ms = max(1000, int((pl.end_time - pl.start_time).total_seconds() * 1000) - 5000)
    step_ms = max(1, t_span_ms // max(1, len(pl.cases)))

    with concurrent.futures.ThreadPoolExecutor(max_workers=pool_workers) as pool:
        futs = []
        for idx, c in enumerate(pl.cases):
            istart = pl.start_time + timedelta(milliseconds=100 + idx * step_ms)
            futs.append(pool.submit(ingest_case, client, pl.project, launch_uuid, suite_uuids[c.suite_idx], c, istart))
        for f in concurrent.futures.as_completed(futs):
            f.result()

    # Finish suites
    for suuid in suite_uuids:
        client.finish_item(
            pl.project,
            suuid,
            launch_uuid=launch_uuid,
            end_time=pl.end_time - timedelta(milliseconds=50),
            status="FAILED" if any(c.status != "PASSED" for c in pl.cases) else "PASSED",
        )

    client.finish_launch(pl.project, launch_uuid, end_time=pl.end_time, status=pl.expected_status)
    verified = wait_launch_stats_ready(client, pl.project, launch_uuid, len(pl.cases), pl.expected_status)
    return {
        "project": pl.project,
        "streamId": pl.stream_id,
        "runTag": pl.run_tag,
        "slotKey": slot_key,
        "launchId": verified.get("id"),
        "launchUuid": launch_uuid,
        "status": verified.get("status"),
        "startTime": verified.get("startTime"),
        "endTime": verified.get("endTime"),
        "statistics": verified.get("statistics"),
        "reused": False,
        "recoveredOrphans": recovered,
    }


def independent_verify_generation(
    client: KeepAliveRpClient,
    config: Dict[str, Any],
    *,
    generation: str,
    as_of: datetime,
    stream_filter: Optional[Sequence[str]] = None,
) -> Dict[str, Any]:
    """
    Independent DATA-READY reconciliation directly against raw ReportPortal APIs.
    Re-reads paginated items & logs from RP and compares against expected scenario facts.
    """
    plan = build_scenario_plan(config, generation=generation, as_of=as_of, stream_filter=stream_filter)
    oracle = compute_independent_oracle(config, plan, generation=generation, as_of=as_of)

    discrepancies: List[str] = []
    verified_launches: List[Dict[str, Any]] = []
    sample_records: Dict[str, Any] = {}
    persisted_long_checks: Dict[str, Any] = {}
    stable_ids_by_stream: Dict[str, Dict[str, set]] = {}

    for pl in plan:
        slot_key = f"{generation}/{pl.stream_id}/{pl.run_tag}"
        matches = client.find_launches_by_attr(pl.project, "pf.seed_slot", slot_key, mode=pl.mode)
        # Filter out recovered orphans if any exist with a different status
        exact = [
            m
            for m in matches
            if str(m.get("status") or "").upper() == pl.expected_status.upper()
            and int((((m.get("statistics") or {}).get("executions")) or {}).get("total") or 0) == len(pl.cases)
        ]
        if len(exact) != 1:
            discrepancies.append(
                f"{slot_key}: expected exactly 1 matching launch (status={pl.expected_status}, total={len(pl.cases)}), found {len(exact)} (total slot matches={len(matches)})"
            )
            continue

        row = exact[0]
        lid = int(row["id"])
        ex = ((row.get("statistics") or {}).get("executions")) or {}
        df = ((row.get("statistics") or {}).get("defects")) or {}
        exp_passed = sum(1 for c in pl.cases if c.status == "PASSED")
        exp_failed = sum(1 for c in pl.cases if c.status == "FAILED")
        exp_intr = sum(1 for c in pl.cases if c.status == "INTERRUPTED")
        exp_ti = sum(1 for c in pl.cases if c.status == "FAILED" and c.defect_code == "ti001")
        exp_pb = sum(1 for c in pl.cases if c.status == "FAILED" and c.defect_code == "pb001")
        exp_ab = sum(1 for c in pl.cases if c.status == "FAILED" and c.defect_code == "ab001")
        exp_si = sum(1 for c in pl.cases if c.status == "FAILED" and c.defect_code == "si001")

        obs_total = int(ex.get("total") or 0)
        obs_passed = int(ex.get("passed") or 0)
        obs_failed = int(ex.get("failed") or 0)
        obs_ti = int((df.get("to_investigate") or {}).get("total") or 0)
        obs_pb = int((df.get("product_bug") or {}).get("total") or 0)
        obs_ab = int((df.get("automation_bug") or {}).get("total") or 0)
        obs_si = int((df.get("system_issue") or {}).get("total") or 0)

        # Note: RP counts INTERRUPTED leaves under `executions.failed` in launch statistics; verify leaf items directly!
        if obs_total != len(pl.cases) or obs_passed != exp_passed or obs_failed != (exp_failed + exp_intr):
            discrepancies.append(
                f"{slot_key} (#{lid}): exec mismatch expected total={len(pl.cases)} passed={exp_passed} failed+intr={exp_failed + exp_intr}, "
                f"observed total={obs_total} passed={obs_passed} failed={obs_failed}"
            )
        if (obs_ti, obs_pb, obs_ab, obs_si) != (exp_ti, exp_pb, exp_ab, exp_si):
            discrepancies.append(
                f"{slot_key} (#{lid}): defect mismatch expected ti/pb/ab/si={(exp_ti, exp_pb, exp_ab, exp_si)}, "
                f"observed={(obs_ti, obs_pb, obs_ab, obs_si)}"
            )

        # Read ALL paginated items from RP API for exact leaf, identity, retry, and long-content reconciliation!
        all_items = client.list_launch_items_all(pl.project, lid, page_size=300)
        leaves = [
            it
            for it in all_items
            if it.get("hasStats") is True
            and it.get("hasChildren") is False
            and int((((it.get("statistics") or {}).get("executions")) or {}).get("total") or 0) == 1
        ]
        if len(leaves) != len(pl.cases):
            discrepancies.append(
                f"{slot_key} (#{lid}): paginated statistical leaf count {len(leaves)} != expected {len(pl.cases)}"
            )
        leaf_status_counts = {
            "PASSED": sum(1 for it in leaves if it.get("status") == "PASSED"),
            "FAILED": sum(1 for it in leaves if it.get("status") == "FAILED"),
            "INTERRUPTED": sum(1 for it in leaves if it.get("status") == "INTERRUPTED"),
        }
        if leaf_status_counts != {"PASSED": exp_passed, "FAILED": exp_failed, "INTERRUPTED": exp_intr}:
            discrepancies.append(
                f"{slot_key} (#{lid}): leaf status breakdown {leaf_status_counts} != expected P={exp_passed} F={exp_failed} I={exp_intr}"
            )

        tcids = {str(it.get("testCaseId") or "") for it in leaves}
        expected_tcids = {c.test_case_id for c in pl.cases}
        if tcids != expected_tcids:
            discrepancies.append(
                f"{slot_key} (#{lid}): stable testCaseId set drift (missing={len(expected_tcids - tcids)}, extra={len(tcids - expected_tcids)})"
            )
        stable_ids_by_stream.setdefault(pl.stream_id, {})[pl.run_tag] = tcids

        # Verify special samples & persisted long content on ccd r4
        if pl.stream_id == "ccd-regression-sit" and pl.run_tag == "r4":
            by_tcid = {str(it.get("testCaseId") or ""): it for it in leaves}
            planned_by_tcid = {c.test_case_id: c for c in pl.cases}
            for tag_name, key_tcid in [
                ("S06_CASE_A", CASE_A_TCID),
                ("S06_CASE_B", CASE_B_TCID),
                ("S06_CASE_C", CASE_C_TCID),
                ("S05_LONG_EVIDENCE", LONG_EVIDENCE_TCID),
                ("S05_UNREACHABLE_REF", UNREACHABLE_REF_TCID),
                ("S04_ORIGIN_PAGE_SAMPLE_1", "ccd::case-0195"),
                ("S04_ORIGIN_PAGE_SAMPLE_2", "ccd::case-0248"),
            ]:
                it = by_tcid.get(key_tcid)
                pc = planned_by_tcid.get(key_tcid)
                if not it or not pc:
                    discrepancies.append(f"ccd r4: missing designated sample {tag_name} ({key_tcid})")
                    continue
                logs = client.list_item_logs(pl.project, int(it["id"]))
                persisted_name = str(it.get("name") or "")
                persisted_log_len = max((len(str(lg.get("message") or "")) for lg in logs), default=0)
                requested_log_len = max((len(m) for _, m in pc.logs), default=0)
                if persisted_name != pc.name:
                    discrepancies.append(
                        f"ccd r4 {tag_name}: persisted name len {len(persisted_name)} != requested {len(pc.name)}"
                    )
                if persisted_log_len != requested_log_len:
                    discrepancies.append(
                        f"ccd r4 {tag_name}: persisted log len {persisted_log_len} != requested {requested_log_len}"
                    )
                sample_records[tag_name] = {
                    "project": pl.project,
                    "streamId": pl.stream_id,
                    "launchId": lid,
                    "itemId": int(it["id"]),
                    "testCaseId": key_tcid,
                    "status": it.get("status"),
                    "defectLocator": ((it.get("issue") or {}).get("issueType")),
                    "codeRef": it.get("codeRef"),
                    "requestedNameLength": len(pc.name),
                    "persistedNameLength": len(persisted_name),
                    "requestedMaxLogLength": requested_log_len,
                    "persistedMaxLogLength": persisted_log_len,
                    "logCount": len(logs),
                    "name": persisted_name,
                }
            # Verify retry counts on r4
            retried_leaves = [it for it in leaves if it.get("hasRetries") is True or len(it.get("retries") or []) > 0]
            if len(retried_leaves) != 4:
                discrepancies.append(f"ccd r4: expected 4 retried leaf cases (2 recovered + 2 exhausted), got {len(retried_leaves)}")
            persisted_long_checks = {
                "longSampleNameUntruncated": sample_records.get("S05_LONG_EVIDENCE", {}).get("persistedNameLength")
                == sample_records.get("S05_LONG_EVIDENCE", {}).get("requestedNameLength"),
                "longSampleLogUntruncated": sample_records.get("S05_LONG_EVIDENCE", {}).get("persistedMaxLogLength")
                == sample_records.get("S05_LONG_EVIDENCE", {}).get("requestedMaxLogLength"),
                "retriedLeafCount": len(retried_leaves),
            }

        verified_launches.append(
            {
                "project": pl.project,
                "streamId": pl.stream_id,
                "runTag": pl.run_tag,
                "slotKey": slot_key,
                "launchId": lid,
                "launchUuid": row.get("uuid"),
                "mode": pl.mode,
                "runType": pl.run_type,
                "status": row.get("status"),
                "startTime": row.get("startTime"),
                "endTime": row.get("endTime"),
                "leafCounts": leaf_status_counts,
                "defects": {"ti": obs_ti, "pb": obs_pb, "ab": obs_ab, "si": obs_si},
                "totalApiItemsIncludingSuites": len(all_items),
            }
        )

    # Cross-run identity stability check on primary CCD stream & NCD interrupted reconciliation
    if "ccd-regression-sit" in stable_ids_by_stream:
        tags = stable_ids_by_stream["ccd-regression-sit"]
        if "r3" in tags and "r4" in tags and tags["r3"] != tags["r4"]:
            discrepancies.append("ccd-regression-sit: r3 baseline and r4 current testCaseId sets do not match 1:1")
    if "ncd-settlement-sit" in stable_ids_by_stream:
        tags = stable_ids_by_stream["ncd-settlement-sit"]
        if "r1-base" in tags and "r2-interrupted" in tags:
            unobs = len(tags["r1-base"] - tags["r2-interrupted"])
            if unobs != 8:
                discrepancies.append(f"ncd-settlement-sit: expected 8 unobserved baseline cases, got {unobs}")

    # Verify generation isolation: no cross-generation launch accidentally tagged with this pf.gen
    for sdef in config["streams"]:
        if stream_filter and sdef["id"] not in stream_filter:
            continue
        gen_rows = client.find_launches_by_attr(sdef["project"], "pf.gen", generation, mode="DEFAULT")
        matching_stream_rows = [
            r
            for r in gen_rows
            if any(a.get("key") == "pf.stream" and a.get("value") == sdef["match"]["pf.stream"] for a in (r.get("attributes") or []))
            and any(a.get("key") == "pf.env" and a.get("value") == sdef["match"]["pf.env"] for a in (r.get("attributes") or []))
        ]
        expected_default_count = sum(1 for p in plan if p.stream_id == sdef["id"] and p.mode == "DEFAULT")
        if len(matching_stream_rows) != expected_default_count:
            discrepancies.append(
                f"generation isolation {sdef['id']}: found {len(matching_stream_rows)} DEFAULT launches for pf.gen:{generation}, expected {expected_default_count}"
            )

    verdict = "PASS" if not discrepancies else "FAIL"
    return {
        "schemaVersion": 1,
        "verdict": verdict,
        "verifiedAtUtc": fmt_iso_utc(utc_now()),
        "generation": generation,
        "asOfUtc": fmt_iso_utc(as_of),
        "discrepancyCount": len(discrepancies),
        "discrepancies": discrepancies,
        "expectedOracle": oracle,
        "verifiedLaunches": verified_launches,
        "designatedSamples": sample_records,
        "persistedLongChecks": persisted_long_checks,
    }


def apply_k8s_streams_config(
    config: Dict[str, Any],
    generation: str,
    *,
    kubeconfig: str,
    releases: Sequence[Tuple[str, str, str]],  # (namespace, configmap_name, deploy_name)
) -> Dict[str, Any]:
    """Update ConfigMap streams.yaml on isolated candidate/baseline deployments ONLY (never stable rp-portfolio)."""
    streams_yaml = render_streams_yaml(config, generation)
    cfg_sha = sha256_bytes(streams_yaml.encode("utf-8"))
    env = dict(os.environ)
    env["KUBECONFIG"] = kubeconfig
    env["PATH"] = env.get("PATH", "") + ":/opt/homebrew/bin:/usr/local/bin"

    applied = []
    for ns, cm_name, deploy_name in releases:
        if ns == "rp-portfolio":
            raise RuntimeError("SAFETY BLOCK: refusing to modify stable rp-portfolio namespace!")
        patch_obj = {"data": {"streams.yaml": streams_yaml}}
        subprocess.check_call(
            ["kubectl", "-n", ns, "patch", "configmap", cm_name, "--type=merge", "-p", json.dumps(patch_obj)],
            env=env,
            stdout=subprocess.DEVNULL,
        )
        subprocess.check_call(
            ["kubectl", "-n", ns, "rollout", "restart", f"deployment/{deploy_name}"],
            env=env,
            stdout=subprocess.DEVNULL,
        )
        subprocess.check_call(
            ["kubectl", "-n", ns, "rollout", "status", f"deployment/{deploy_name}", "--timeout=120s"],
            env=env,
            stdout=subprocess.DEVNULL,
        )
        applied.append({"namespace": ns, "configMap": cm_name, "deployment": deploy_name, "streamsYamlSha256": cfg_sha})
    return {"generation": generation, "streamsYamlSha256": cfg_sha, "applied": applied}


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="QI Craft Scenario Seeder, Independent Verifier & UAT Refresh")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG_PATH)
    parser.add_argument("--endpoint", default=None)
    sub = parser.add_subparsers(dest="cmd", required=True)

    for name in ("preview", "seed", "verify", "refresh"):
        sp = sub.add_parser(name)
        sp.add_argument("--generation", default=None, help="Explicit generation marker (pf.gen value)")
        sp.add_argument("--as-of", default="now", help="Fixed UTC ISO anchor or 'now'")
        sp.add_argument("--streams", default=None, help="Optional comma-separated stream ID subset")
        sp.add_argument("--manifest-out", type=Path, default=None)
        if name in ("seed", "refresh"):
            sp.add_argument("--workers", type=int, default=8)
            sp.add_argument("--no-wait-lock", action="store_true")
        if name == "refresh":
            sp.add_argument("--apply-k8s", action="store_true", help="Switch isolated candidate & baseline ConfigMaps after verification PASS")
            sp.add_argument("--kubeconfig", default=os.environ.get("KUBECONFIG", str(Path.home() / ".kube/rp2607.config")))
            sp.add_argument("--skip-baseline-k8s", action="store_true", help="Only update rp-portfolio-candidate ConfigMap")

    args = parser.parse_args(argv)
    config = json.loads(args.config.read_text(encoding="utf-8"))
    endpoint = (args.endpoint or os.environ.get("RP_ENDPOINT") or config["reportportal"]["defaultEndpoint"]).rstrip("/")
    as_of = parse_iso_utc(args.as_of)
    stream_filter = [s.strip() for s in args.streams.split(",") if s.strip()] if args.streams else None
    generation = args.generation or f"qi-craft-uat-{as_of.strftime('%Y%m%dT%H%M%SZ')}"

    # Validate allowlist before any work
    allowlist = set(config["allowlistProjects"])
    for s in config["streams"]:
        if s["project"] not in allowlist:
            raise SystemExit(f"SAFETY BLOCK: stream {s['id']} targets non-allowlisted project {s['project']}")

    plan = build_scenario_plan(config, generation=generation, as_of=as_of, stream_filter=stream_filter)
    oracle = compute_independent_oracle(config, plan, generation=generation, as_of=as_of)
    streams_yaml = render_streams_yaml(config, generation)
    cfg_fingerprint = sha256_bytes(streams_yaml.encode("utf-8"))

    if args.cmd == "preview":
        summary = {
            "mode": "preview (zero writes)",
            "endpoint": endpoint,
            "scenarioVersion": config["scenarioVersion"],
            "seederSourceSha": git_head_sha(),
            "configSha256": sha256_file(args.config),
            "renderedStreamsYamlSha256": cfg_fingerprint,
            "generation": generation,
            "asOfUtc": fmt_iso_utc(as_of),
            "timezone": config["timezone"],
            "allowlistProjects": sorted(allowlist),
            "plannedLaunchCount": len(plan),
            "plannedTotalLeaves": sum(len(l.cases) for l in plan),
            "launches": [
                {
                    "project": l.project,
                    "streamId": l.stream_id,
                    "runTag": l.run_tag,
                    "mode": l.mode,
                    "runType": l.run_type,
                    "status": l.expected_status,
                    "endTimeUtc": fmt_iso_utc(l.end_time),
                    "leafCount": len(l.cases),
                }
                for l in plan
            ],
            "expectedOracle": oracle,
        }
        print(json.dumps(summary, indent=2, ensure_ascii=False))
        return 0

    token = resolve_bearer_token(endpoint)
    client = KeepAliveRpClient(endpoint, token, api_base_path=config["reportportal"]["apiBasePath"])

    if args.cmd == "verify":
        report = independent_verify_generation(client, config, generation=generation, as_of=as_of, stream_filter=stream_filter)
        if args.manifest_out:
            args.manifest_out.parent.mkdir(parents=True, exist_ok=True)
            args.manifest_out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 0 if report["verdict"] == "PASS" else 1

    # seed or refresh -> acquire per-generation lock to prevent concurrent mutation
    lock_path = Path(f"/tmp/qi-craft-scenario-{generation}.lock")
    with lock_path.open("w") as lock_fh:
        flags = fcntl.LOCK_EX | (fcntl.LOCK_NB if args.no_wait_lock else 0)
        try:
            fcntl.flock(lock_fh.fileno(), flags)
        except BlockingIOError:
            raise SystemExit(f"Concurrent write in progress for generation {generation} ({lock_path}). Aborting safely.")

        # Ensure allowlisted synthetic projects exist and assign viewer `nick` (only on these 3 new synthetic projects)
        target_projects = sorted({l.project for l in plan})
        for proj in target_projects:
            if proj not in allowlist:
                raise SystemExit(f"SAFETY BLOCK: refusing to touch non-allowlisted project {proj}")
            if client.get_project(proj) is None:
                client.create_project(proj)
                print(f"[seed] Created synthetic project: {proj}", file=sys.stderr)
            # Keep deterministic synthetic defect labels (never overwritten by RP Auto-Analyzer)
            client.disable_auto_analyzer(proj)
            # Assign owner user `nick` if present in RP so both `superadmin` and `nick` can view UAT links.
            try:
                client.assign_user_to_project(proj, "nick", "PROJECT_MANAGER")
            except RpApiError:
                pass

        t0 = time.monotonic()
        seeded_rows = []
        for idx, pl in enumerate(plan, 1):
            print(
                f"[seed] ({idx}/{len(plan)}) {pl.project}/{pl.stream_id} [{pl.run_tag}] ({len(pl.cases)} leaves)...",
                file=sys.stderr,
                flush=True,
            )
            res = seed_single_launch(client, pl, generation=generation, workers=args.workers)
            seeded_rows.append(res)
            print(
                f"       -> launchId={res['launchId']} status={res['status']} reused={res['reused']}",
                file=sys.stderr,
                flush=True,
            )
        elapsed_s = round(time.monotonic() - t0, 2)

        # Independently verify after seed/refresh!
        verify_report = independent_verify_generation(client, config, generation=generation, as_of=as_of, stream_filter=stream_filter)
        if verify_report["verdict"] != "PASS":
            print(json.dumps(verify_report, indent=2, ensure_ascii=False))
            raise SystemExit(f"Verification FAILED for generation {generation} ({verify_report['discrepancyCount']} discrepancies). Existing deployments untouched.")

        k8s_result = None
        if args.cmd == "refresh" and args.apply_k8s:
            targets = [("rp-portfolio-candidate", "rp-portfolio-candidate-config", "rp-portfolio-candidate")]
            if not args.skip_baseline_k8s:
                targets.append(("rp-portfolio-baseline", "rp-portfolio-baseline-config", "rp-portfolio-baseline"))
            k8s_result = apply_k8s_streams_config(config, generation, kubeconfig=args.kubeconfig, releases=targets)

        manifest = {
            "schemaVersion": 1,
            "scenarioVersion": config["scenarioVersion"],
            "generation": generation,
            "marker": f"pf.gen:{generation}",
            "seederPath": "seeder/qi_craft_scenario.py",
            "seederSourceSha": git_head_sha(),
            "configPath": str(args.config.relative_to(REPO_ROOT)) if args.config.is_relative_to(REPO_ROOT) else str(args.config),
            "configSha256": sha256_file(args.config),
            "renderedStreamsYamlSha256": cfg_fingerprint,
            "generatedAtUtc": fmt_iso_utc(utc_now()),
            "asOfUtc": fmt_iso_utc(as_of),
            "timezone": config["timezone"],
            "businessDateRule": "Derived in Asia/Shanghai from each launch endTime; freshness governed strictly by launch.endTime vs cadenceMinutes(1440)+graceMinutes(120).",
            "isolationMechanism": "3 isolated synthetic RP projects (qi-craft-clearing, qi-craft-risk, qi-craft-connectivity) + launch attribute pf.gen:<generation> matched in streams.yaml.",
            "endpoint": endpoint,
            "seedElapsedSeconds": elapsed_s,
            "targetProjects": target_projects,
            "launches": seeded_rows,
            "expectedOracle": oracle,
            "independentVerification": {
                "verdict": verify_report["verdict"],
                "verifiedAtUtc": verify_report["verifiedAtUtc"],
                "discrepancyCount": verify_report["discrepancyCount"],
                "persistedLongChecks": verify_report["persistedLongChecks"],
            },
            "designatedSamples": verify_report["designatedSamples"],
            "k8sConfigUpdate": k8s_result,
            "uatUrls": {
                "candidateStandalone": "http://rp-2607.localhost:18080/portfolio-craft/#/",
                "baseline062Comparison": "http://rp-baseline-062.localhost:18080/portfolio/#/",
                "candidateRpHostPortfolio": "http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/portfolio-craft",
                "candidateRpHostProject": "http://rp-2607.localhost:18080/ui/#qi-craft-clearing/plugin/project-quality-craft",
                "stableUntouched": "http://rp-2607.localhost:18080/portfolio/#/",
            },
            "replayCommands": {
                "preview": f"python3 seeder/qi_craft_scenario.py preview --generation {generation} --as-of {fmt_iso_utc(as_of)}",
                "seedOrResume": f"python3 seeder/qi_craft_scenario.py seed --generation {generation} --as-of {fmt_iso_utc(as_of)}",
                "verify": f"python3 seeder/qi_craft_scenario.py verify --generation {generation} --as-of {fmt_iso_utc(as_of)}",
                "ownerOneCommandRefresh": "python3 seeder/qi_craft_scenario.py refresh --apply-k8s",
            },
        }
        out_path = args.manifest_out or DEFAULT_MANIFEST_PATH
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(
            json.dumps(
                {
                    "status": "OK",
                    "cmd": args.cmd,
                    "generation": generation,
                    "asOfUtc": fmt_iso_utc(as_of),
                    "launchCount": len(seeded_rows),
                    "reusedCount": sum(1 for r in seeded_rows if r["reused"]),
                    "verifyVerdict": verify_report["verdict"],
                    "earliestFreshStreamStaleAtUtc": oracle["earliestFreshStreamStaleAtUtc"],
                    "manifestPath": str(out_path),
                    "k8sConfigUpdate": k8s_result,
                },
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0


if __name__ == "__main__":
    sys.exit(main())
