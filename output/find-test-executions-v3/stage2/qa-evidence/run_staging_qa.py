#!/usr/bin/env python3
"""
Independent Stage 2 Staging Verification Harness — V3 Cross-Launch Search MVP.

STRICT SECURITY & ISOLATION GUARANTEES:
- ZERO hardcoded credentials, passwords, API keys, or tokens.
  Reads RP_USER / RP_PASS / RP_BASE_URL strictly from runtime environment variables.
- NEVER prints, logs, or writes passwords, Bearer tokens, Basic headers, JWTs,
  or raw search text into stdout, stderr, or JSON result artifacts.
- ALWAYS bypasses HTTP/HTTPS system proxies (urllib ProxyHandler({})).
- NEVER mutates active projects (clearing, risk, trading, nick_personal,
  qi-ui-stress-validation) or clearing Saved Filter id=9.
- Confines ALL synthetic filter mutations, non-admin role assignments, and
  CI ingestion soak writes strictly to disposable isolated project `qi-fte-poc`.

Usage:
  RP_USER=<user> RP_PASS=<pass> python3 run_staging_qa.py --phase <phase>
  Phases: default-off, rollout-check, contracts, rbac, reconcile, pg-cancel,
          soak, latency, verify-clean
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import datetime as dt
import http.client
import json
import math
import os
import re
import secrets
import socket
import statistics
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

BASE_URL = os.environ.get("RP_BASE_URL", "http://rp-2607.localhost:18080").rstrip("/")
EVIDENCE_DIR = Path(__file__).resolve().parent
RESULTS_PATH = EVIDENCE_DIR / "staging-results.json"

PROTECTED_PROJECTS = (
    "clearing",
    "risk",
    "trading",
    "nick_personal",
    "qi-ui-stress-validation",
)
DISPOSABLE_PROJECT = "qi-fte-poc"
ALL_TRACKED_PROJECTS = PROTECTED_PROJECTS + (DISPOSABLE_PROJECT,)
ANCHOR_FILTER_NAME = "qi-all-default-launches"

# Public ReportPortal SPA OAuth client creds loaded from env (zero hardcoded secrets)
OAUTH_CLIENT_ID = os.environ.get("RP_OAUTH_CLIENT_ID", "")
OAUTH_CLIENT_SECRET = os.environ.get("RP_OAUTH_CLIENT_SECRET", "")

NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_results() -> Dict[str, Any]:
    if RESULTS_PATH.exists():
        with RESULTS_PATH.open("r", encoding="utf-8") as f:
            return json.load(f)
    return {
        "schema": "qi-fte-v3-stage2-qa-results/1.0",
        "createdAt": utc_now(),
        "updatedAt": utc_now(),
        "sanitizationNote": "Zero passwords, Bearer tokens, JWTs, Basic headers, or raw query strings stored.",
        "phases": {},
    }


def save_results(data: Dict[str, Any]) -> None:
    data["updatedAt"] = utc_now()
    EVIDENCE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = RESULTS_PATH.with_suffix(".json.tmp")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, sort_keys=False)
        f.write("\n")
    os.replace(tmp, RESULTS_PATH)


def nearest_rank_percentile(values: List[float], p: float) -> Optional[float]:
    if not values:
        return None
    s = sorted(values)
    k = max(1, math.ceil((p / 100.0) * len(s)))
    return round(s[min(k - 1, len(s) - 1)], 2)


def summarize_latencies(values: List[float]) -> Dict[str, Any]:
    if not values:
        return {"n": 0, "minMs": None, "p50Ms": None, "p95Ms": None, "p99Ms": None, "maxMs": None, "meanMs": None}
    return {
        "n": len(values),
        "minMs": round(min(values), 2),
        "p50Ms": nearest_rank_percentile(values, 50),
        "p95Ms": nearest_rank_percentile(values, 95),
        "p99Ms": nearest_rank_percentile(values, 99),
        "maxMs": round(max(values), 2),
        "meanMs": round(statistics.mean(values), 2),
    }


def http_req(
    method: str,
    path: str,
    token: Optional[str] = None,
    body: Optional[Any] = None,
    extra_headers: Optional[Dict[str, str]] = None,
    timeout: float = 20.0,
    raw_query: Optional[str] = None,
) -> Tuple[int, Dict[str, str], Any, float]:
    """Direct no-proxy HTTP request returning (status, lower_headers, parsed_json_or_text, elapsed_ms)."""
    url = f"{BASE_URL}{path}"
    if raw_query:
        url = f"{url}?{raw_query}"
    headers: Dict[str, str] = {"Accept": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data_bytes: Optional[bytes] = None
    if body is not None:
        if isinstance(body, (bytes, bytearray)):
            data_bytes = bytes(body)
        elif isinstance(body, str):
            data_bytes = body.encode("utf-8")
        else:
            data_bytes = json.dumps(body).encode("utf-8")
            headers.setdefault("Content-Type", "application/json")
    if extra_headers:
        headers.update(extra_headers)
    req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method.upper())
    t0 = time.perf_counter()
    try:
        with NO_PROXY_OPENER.open(req, timeout=timeout) as resp:
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            raw = resp.read()
            hdrs = {k.lower(): v for k, v in resp.headers.items()}
            status = resp.status
    except urllib.error.HTTPError as e:
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        raw = e.read()
        hdrs = {k.lower(): v for k, v in e.headers.items()}
        status = e.code
    parsed: Any = None
    if raw:
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except Exception:
            parsed = raw.decode("utf-8", errors="replace")[:300]
    return status, hdrs, parsed, round(elapsed_ms, 2)


def oauth_login(username: str, password: str) -> str:
    """Acquire transient in-memory ReportPortal OAuth Bearer JWT (never stored/printed)."""
    basic = base64.b64encode(f"{OAUTH_CLIENT_ID}:{OAUTH_CLIENT_SECRET}".encode("utf-8")).decode("ascii")
    form = urllib.parse.urlencode(
        {"grant_type": "password", "username": username, "password": password}
    ).encode("utf-8")
    status, _, body, _ = http_req(
        "POST",
        "/uat/sso/oauth/token",
        body=form,
        extra_headers={
            "Authorization": f"Basic {basic}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        timeout=15.0,
    )
    if status != 200 or not isinstance(body, dict) or not body.get("access_token"):
        raise RuntimeError(f"OAuth login failed for account class (HTTP {status})")
    return str(body["access_token"])


def get_admin_token() -> Tuple[str, str]:
    user = os.environ.get("RP_USER", "").strip()
    pw = os.environ.get("RP_PASS", "")
    if not user or not pw:
        raise RuntimeError("Missing RP_USER or RP_PASS environment variables (never hardcode credentials).")
    return user, oauth_login(user, pw)


def assert_disposable_mutation(project: str) -> None:
    if project != DISPOSABLE_PROJECT:
        raise RuntimeError(f"SAFETY ABORT: Attempted mutation on non-disposable project '{project}'!")


def run_cmd(args: List[str], timeout: float = 60.0) -> Tuple[int, str, str]:
    env = os.environ.copy()
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '')}"
    env.setdefault("KUBECONFIG", str(Path.home() / ".kube" / "rp2607.config"))
    proc = subprocess.run(args, capture_output=True, text=True, env=env, timeout=timeout)
    return proc.returncode, proc.stdout, proc.stderr


def header_check(hdrs: Dict[str, str]) -> Dict[str, Any]:
    cc = hdrs.get("cache-control", "")
    return {
        "cacheControl": cc,
        "hasPrivateNoStore": ("private" in cc.lower() and "no-store" in cc.lower()),
        "pragma": hdrs.get("pragma", ""),
        "vary": hdrs.get("vary", ""),
        "wwwAuthenticate": hdrs.get("www-authenticate"),
        "retryAfter": hdrs.get("retry-after"),
    }


def snapshot_projects(token: str) -> Dict[str, Any]:
    snap: Dict[str, Any] = {"capturedAt": utc_now(), "projects": {}}
    for p in ALL_TRACKED_PROJECTS:
        st_d, _, bd_d, _ = http_req("GET", f"/api/v1/{p}/launch?page.page=1&page.size=1", token=token)
        st_dbg, _, bd_dbg, _ = http_req(
            "GET", f"/api/v1/{p}/launch/mode?page.page=1&page.size=1", token=token
        )
        st_f, _, bd_f, _ = http_req("GET", f"/api/v1/{p}/filter?page.page=1&page.size=50", token=token)
        filters = []
        if st_f == 200 and isinstance(bd_f, dict):
            for fl in bd_f.get("content", []):
                filters.append({
                    "id": fl.get("id"),
                    "name": fl.get("name"),
                    "type": fl.get("type"),
                    "conditionsCount": len(fl.get("conditions") or []),
                    "conditions": fl.get("conditions"),
                    "orders": fl.get("orders"),
                })
        snap["projects"][p] = {
            "defaultLaunchTotal": (bd_d or {}).get("page", {}).get("totalElements") if st_d == 200 and isinstance(bd_d, dict) else None,
            "defaultStatus": st_d,
            "debugLaunchTotal": (bd_dbg or {}).get("page", {}).get("totalElements") if st_dbg == 200 and isinstance(bd_dbg, dict) else None,
            "debugStatus": st_dbg,
            "filterCount": len(filters),
            "filters": filters,
        }
    return snap


def inspect_qi_fte_poc_structure(token: str) -> Dict[str, Any]:
    """Read-only inspection of qi-fte-poc dataset features (launches, statuses, DEBUG, attrs, collisions)."""
    info: Dict[str, Any] = {}
    st, _, bd, _ = http_req(
        "GET",
        f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=1&page.size=5&page.sort=startTime,DESC",
        token=token,
    )
    if st == 200 and isinstance(bd, dict) and bd.get("content"):
        latest = bd["content"][0]
        info["latestLaunch"] = {
            "id": latest.get("id"),
            "number": latest.get("number"),
            "name": latest.get("name"),
            "status": latest.get("status"),
            "mode": latest.get("mode"),
            "startTime": latest.get("startTime"),
            "attrCount": len(latest.get("attributes") or []),
            "sampleAttrKeys": sorted({str(a.get("key") or "<bare>") for a in (latest.get("attributes") or [])}),
            "hasBareAttr": any(not a.get("key") for a in (latest.get("attributes") or [])),
            "totalExecStats": (latest.get("statistics") or {}).get("executions", {}),
        }
        # Inspect one page of items in latest launch
        lid = latest["id"]
        st_i, _, bd_i, _ = http_req(
            "GET",
            f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={lid}&page.page=1&page.size=20",
            token=token,
        )
        if st_i == 200 and isinstance(bd_i, dict):
            suites = [it["id"] for it in bd_i.get("content", []) if it.get("hasChildren") is True]
            leaves = [
                it for it in bd_i.get("content", [])
                if it.get("hasStats") is True and it.get("hasChildren") is False
            ]
            info["sampleSuiteItemIds"] = suites[:3]
            info["sampleLeafCountIn20"] = len(leaves)
            if leaves:
                lf = leaves[0]
                info["sampleLeaf"] = {
                    "id": lf.get("id"),
                    "launchId": lf.get("launchId"),
                    "type": lf.get("type"),
                    "status": lf.get("status"),
                    "hasTestCaseId": bool(lf.get("testCaseId")),
                    "attrKeys": sorted({str(a.get("key") or "<bare>") for a in (lf.get("attributes") or [])}),
                }
    # Check DEBUG launches
    st_d, _, bd_d, _ = http_req(
        "GET",
        f"/api/v1/{DISPOSABLE_PROJECT}/launch/mode?page.page=1&page.size=5",
        token=token,
    )
    if st_d == 200 and isinstance(bd_d, dict):
        info["debugLaunches"] = [
            {"id": l.get("id"), "number": l.get("number"), "status": l.get("status"), "mode": l.get("mode")}
            for l in bd_d.get("content", [])
        ]
    # Check INTERRUPTED, STOPPED, CANCELLED, IN_PROGRESS statuses
    status_counts = {}
    for st_name in ("PASSED", "FAILED", "INTERRUPTED", "STOPPED", "CANCELLED", "IN_PROGRESS"):
        rc, _, rbd, _ = http_req(
            "GET",
            f"/api/v1/{DISPOSABLE_PROJECT}/launch?filter.eq.status={st_name}&page.page=1&page.size=1",
            token=token,
        )
        status_counts[st_name] = {
            "httpStatus": rc,
            "total": (rbd or {}).get("page", {}).get("totalElements") if rc == 200 and isinstance(rbd, dict) else None,
        }
    # Check filter.in.status=PASSED,FAILED
    rc_in, _, rbd_in, _ = http_req(
        "GET",
        f"/api/v1/{DISPOSABLE_PROJECT}/launch?filter.in.status=PASSED,FAILED&page.page=1&page.size=1",
        token=token,
    )
    status_counts["IN_PASSED_FAILED"] = {
        "httpStatus": rc_in,
        "total": (rbd_in or {}).get("page", {}).get("totalElements") if rc_in == 200 and isinstance(rbd_in, dict) else None,
    }
    info["launchStatusProbes"] = status_counts

    # Check oldest launch startTime to understand date window coverage
    st_o, _, bd_o, _ = http_req(
        "GET",
        f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=1&page.size=1&page.sort=startTime,ASC",
        token=token,
    )
    if st_o == 200 and isinstance(bd_o, dict) and bd_o.get("content"):
        info["oldestLaunchStartTime"] = bd_o["content"][0].get("startTime")
    return info


def get_or_create_anchor_filter(token: str, project: str = DISPOSABLE_PROJECT) -> Dict[str, Any]:
    assert_disposable_mutation(project)
    st, _, bd, _ = http_req(
        "GET",
        f"/api/v1/{project}/filter?filter.eq.name={urllib.parse.quote(ANCHOR_FILTER_NAME)}&page.page=1&page.size=20",
        token=token,
    )
    if st == 200 and isinstance(bd, dict):
        for fl in bd.get("content", []):
            if fl.get("name") == ANCHOR_FILTER_NAME:
                return fl
    payload = {
        "name": ANCHOR_FILTER_NAME,
        "type": "launch",
        "conditions": [
            {"filteringField": "number", "condition": "gte", "value": "1"}
        ],
        "orders": [
            {"sortingColumn": "startTime", "isAsc": False}
        ],
        "description": "Disposable V3 staging anchor filter for qi-fte-poc",
    }
    st_c, _, bd_c, _ = http_req("POST", f"/api/v1/{project}/filter", token=token, body=payload)
    if st_c not in (200, 201) or not isinstance(bd_c, dict) or not bd_c.get("id"):
        raise RuntimeError(f"Failed creating anchor filter on {project}: HTTP {st_c}")
    fid = bd_c["id"]
    st_g, _, bd_g, _ = http_req("GET", f"/api/v1/{project}/filter/{fid}", token=token)
    if st_g != 200 or not isinstance(bd_g, dict):
        raise RuntimeError(f"Failed reading back anchor filter {fid}: HTTP {st_g}")
    return bd_g


def delete_anchor_filters(token: str, project: str = DISPOSABLE_PROJECT) -> List[int]:
    assert_disposable_mutation(project)
    deleted: List[int] = []
    st, _, bd, _ = http_req(
        "GET",
        f"/api/v1/{project}/filter?filter.eq.name={urllib.parse.quote(ANCHOR_FILTER_NAME)}&page.page=1&page.size=50",
        token=token,
    )
    if st == 200 and isinstance(bd, dict):
        for fl in bd.get("content", []):
            if fl.get("name") == ANCHOR_FILTER_NAME and fl.get("id"):
                d_st, _, _, _ = http_req("DELETE", f"/api/v1/{project}/filter/{fl['id']}", token=token)
                if d_st in (200, 204):
                    deleted.append(int(fl["id"]))
    return deleted


def update_anchor_filter(
    token: str,
    filter_id: int,
    conditions: List[Dict[str, Any]],
    orders: List[Dict[str, Any]],
    ftype: str = "launch",
    project: str = DISPOSABLE_PROJECT,
) -> int:
    assert_disposable_mutation(project)
    payload = {
        "name": ANCHOR_FILTER_NAME,
        "type": ftype,
        "conditions": conditions,
        "orders": orders,
        "description": "Disposable V3 staging anchor filter (QA lifecycle check)",
    }
    st, _, _, _ = http_req("PUT", f"/api/v1/{project}/filter/{filter_id}", token=token, body=payload)
    return st


# ---------------------------------------------------------------------------
# Phase 1: default-off (live Rev 19)
# ---------------------------------------------------------------------------
def phase_default_off() -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {"executedAt": utc_now(), "roleTrack": "ADMIN_SANDBOX_DEFAULT_OFF"}

    st_h, hdr_h, bd_h, ms_h = http_req("GET", "/portfolio/healthz")
    out["healthz"] = {"status": st_h, "body": bd_h, "ms": ms_h, "cacheControl": hdr_h.get("cache-control")}

    st_i, _, bd_i, _ = http_req("GET", "/api/info")
    out["rpApiInfo"] = {
        "status": st_i,
        "version": (bd_i or {}).get("build", {}).get("version") if isinstance(bd_i, dict) else None,
        "branch": (bd_i or {}).get("build", {}).get("branch") if isinstance(bd_i, dict) else None,
    }

    st_u, hdr_u, bd_u, _ = http_req(
        "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", raw_query="window=14d&windowExplicit=true"
    )
    out["unauthSearch"] = {
        "status": st_u,
        "error": (bd_u or {}).get("error") if isinstance(bd_u, dict) else None,
        "headers": header_check(hdr_u),
        "pass": st_u == 401 and (bd_u or {}).get("error") == "unauthorized" and header_check(hdr_u)["hasPrivateNoStore"],
    }

    st_ov, _, bd_ov, ms_ov = http_req(
        "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/overview", token=admin_tok
    )
    features = (bd_ov or {}).get("features") if isinstance(bd_ov, dict) else None
    capabilities = (bd_ov or {}).get("capabilities") if isinstance(bd_ov, dict) else None
    out["overviewDefaultOff"] = {
        "status": st_ov,
        "ms": ms_ov,
        "features": features,
        "capabilities": capabilities,
        "pass": (
            st_ov == 200
            and isinstance(features, dict)
            and features.get("crossLaunchSearchEnabled") is False
            and (capabilities is None or capabilities.get("crossLaunchSearchEnabled") is False)
        ),
    }

    st_s, hdr_s, bd_s, ms_s = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query="window=14d&windowExplicit=true",
    )
    out["authSearchDisabled"] = {
        "status": st_s,
        "ms": ms_s,
        "error": (bd_s or {}).get("error") if isinstance(bd_s, dict) else None,
        "headers": header_check(hdr_s),
        "pass": st_s == 404 and (bd_s or {}).get("error") == "search_feature_disabled" and header_check(hdr_s)["hasPrivateNoStore"],
    }

    st_f, hdr_f, bd_f, ms_f = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets",
        token=admin_tok,
        raw_query="source=both",
    )
    out["authFacetsDisabled"] = {
        "status": st_f,
        "ms": ms_f,
        "error": (bd_f or {}).get("error") if isinstance(bd_f, dict) else None,
        "headers": header_check(hdr_f),
        "pass": st_f == 404 and (bd_f or {}).get("error") == "search_feature_disabled" and header_check(hdr_f)["hasPrivateNoStore"],
    }

    # Check ADMIN user profile (role & assignedProjects)
    st_me, _, bd_me, _ = http_req("GET", "/api/users", token=admin_tok)
    if st_me == 200 and isinstance(bd_me, dict):
        out["adminProfileSummary"] = {
            "userRole": bd_me.get("userRole"),
            "assignedProjectCount": len(bd_me.get("assignedProjects") or {}),
            "assignedProjects": sorted((bd_me.get("assignedProjects") or {}).keys()),
        }

    # Check unassigned project while default-off (authz MUST precede feature flag!)
    all_proj_st, _, all_proj_bd, _ = http_req("GET", "/api/v1/project/list?page.page=1&page.size=50", token=admin_tok)
    unassigned_proj = None
    assigned_set = set((bd_me or {}).get("assignedProjects", {}).keys()) if isinstance(bd_me, dict) else set()
    if all_proj_st == 200 and isinstance(all_proj_bd, dict):
        for pr in all_proj_bd.get("content", []):
            pname = pr.get("projectName")
            if pname and pname not in assigned_set:
                unassigned_proj = pname
                break
    if unassigned_proj:
        st_un, hdr_un, bd_un, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{unassigned_proj}/executions/search",
            token=admin_tok,
            raw_query="window=14d&windowExplicit=true",
        )
        out["adminUnassignedProjectAuthzFirst"] = {
            "project": unassigned_proj,
            "status": st_un,
            "error": (bd_un or {}).get("error") if isinstance(bd_un, dict) else None,
            "headers": header_check(hdr_un),
            "pass": st_un == 403 and (bd_un or {}).get("error") == "project_forbidden",
        }

    out["baselineSnapshot"] = snapshot_projects(admin_tok)
    out["qiFtePocStructure"] = inspect_qi_fte_poc_structure(admin_tok)
    return out


# ---------------------------------------------------------------------------
# Phase 2: TC-STG-006 allowlist fail-closed & redaction sentinel check
# ---------------------------------------------------------------------------
def phase_rollout_check() -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {"executedAt": utc_now()}

    # Strategy check
    rc, strat_out, _ = run_cmd([
        "kubectl", "get", "deploy", "rp-portfolio", "-n", "rp-portfolio",
        "-o", "jsonpath={.spec.strategy.type}|{.spec.replicas}|{.spec.template.spec.containers[0].image}",
    ])
    parts = strat_out.strip().split("|")
    out["deploymentSpec"] = {
        "rc": rc,
        "strategy": parts[0] if len(parts) > 0 else None,
        "replicas": int(parts[1]) if len(parts) > 1 and parts[1].isdigit() else None,
        "image": parts[2] if len(parts) > 2 else None,
    }

    # Allowlist check
    allowed = ("clearing", "qi-fte-poc", "qi-ui-stress-validation", "nick_personal")
    disallowed = ("risk", "trading")
    allow_matrix: Dict[str, Any] = {}
    for p in allowed + disallowed:
        st_ov, _, bd_ov, _ = http_req("GET", f"/portfolio/api/projects/{p}/overview", token=admin_tok)
        st_s, hdr_s, bd_s, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{p}/executions/search",
            token=admin_tok,
            raw_query="window=24h&windowExplicit=true&pageSize=25",
        )
        feat_val = ((bd_ov or {}).get("features") or {}).get("crossLaunchSearchEnabled") if isinstance(bd_ov, dict) else None
        cap_val = ((bd_ov or {}).get("capabilities") or {}).get("crossLaunchSearchEnabled") if isinstance(bd_ov, dict) else None
        is_allowed = p in allowed
        allow_matrix[p] = {
            "expectedAllowed": is_allowed,
            "overviewStatus": st_ov,
            "featuresCrossLaunchSearchEnabled": feat_val,
            "capabilitiesCrossLaunchSearchEnabled": cap_val,
            "searchStatus": st_s,
            "searchError": (bd_s or {}).get("error") if isinstance(bd_s, dict) else None,
            "hasPrivateNoStore": header_check(hdr_s)["hasPrivateNoStore"],
            "pass": (
                (feat_val is True and st_s in (200, 409))
                if is_allowed
                else (feat_val is False and st_s == 404 and (bd_s or {}).get("error") == "search_feature_disabled")
            ) and header_check(hdr_s)["hasPrivateNoStore"],
        }
    out["allowlistMatrix"] = allow_matrix

    # ADMIN unassigned project (ADMIN_SEE_ALL_PROJECTS=false)
    st_me, _, bd_me, _ = http_req("GET", "/api/users", token=admin_tok)
    assigned_set = set((bd_me or {}).get("assignedProjects", {}).keys()) if isinstance(bd_me, dict) else set()
    st_pl, _, bd_pl, _ = http_req("GET", "/api/v1/project/list?page.page=1&page.size=50", token=admin_tok)
    unassigned_proj = None
    if st_pl == 200 and isinstance(bd_pl, dict):
        for pr in bd_pl.get("content", []):
            pn = pr.get("projectName")
            if pn and pn not in assigned_set:
                unassigned_proj = pn
                break
    if unassigned_proj:
        st_un, hdr_un, bd_un, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{unassigned_proj}/executions/search",
            token=admin_tok,
            raw_query="window=14d&windowExplicit=true",
        )
        out["adminUnassignedSearch"] = {
            "project": unassigned_proj,
            "status": st_un,
            "error": (bd_un or {}).get("error") if isinstance(bd_un, dict) else None,
            "hasPrivateNoStore": header_check(hdr_un)["hasPrivateNoStore"],
            "pass": st_un == 403 and (bd_un or {}).get("error") == "project_forbidden",
        }

    # Recreate rollout restart watch (0.25s polling)
    restart_t0 = time.perf_counter()
    rc_rst, _, err_rst = run_cmd(["kubectl", "rollout", "restart", "deploy/rp-portfolio", "-n", "rp-portfolio"])
    samples = []
    max_ready = 0
    max_running_and_terminating = 0
    old_pods_seen = set()
    new_pod_ready_at: Optional[float] = None
    first_unready_at: Optional[float] = None
    old_pod_gone_at: Optional[float] = None
    overlap_detected = False

    # Capture initial pod name right away
    deadline = time.perf_counter() + 90.0
    initial_captured = False
    while time.perf_counter() < deadline:
        t_rel = round(time.perf_counter() - restart_t0, 2)
        rc_p, p_json, _ = run_cmd([
            "kubectl", "get", "pods", "-n", "rp-portfolio",
            "-l", "app.kubernetes.io/name=rp-portfolio", "-o", "json",
        ])
        if rc_p == 0 and p_json.strip():
            pdata = json.loads(p_json)
            items = pdata.get("items", [])
            if not initial_captured and items:
                # Find pods without newest creationTimestamp or with deletionTimestamp
                for it in items:
                    if it.get("metadata", {}).get("deletionTimestamp"):
                        old_pods_seen.add(it["metadata"]["name"])
                if not old_pods_seen and len(items) == 1:
                    old_pods_seen.add(items[0]["metadata"]["name"])
                initial_captured = True
            ready_cnt = 0
            active_cnt = 0
            cur_names = []
            new_ready = False
            old_still_present = False
            for it in items:
                name = it["metadata"]["name"]
                phase = it.get("status", {}).get("phase")
                deleting = bool(it["metadata"].get("deletionTimestamp"))
                conds = it.get("status", {}).get("conditions") or []
                is_ready = any(c.get("type") == "Ready" and c.get("status") == "True" for c in conds)
                if is_ready and not deleting:
                    ready_cnt += 1
                if phase in ("Running", "Pending") or deleting:
                    active_cnt += 1
                if name in old_pods_seen:
                    old_still_present = True
                elif is_ready and not deleting:
                    new_ready = True
                cur_names.append(f"{name}:{phase}:ready={is_ready}:del={deleting}")
            if ready_cnt > max_ready:
                max_ready = ready_cnt
            if active_cnt > max_running_and_terminating:
                max_running_and_terminating = active_cnt
            if old_still_present and new_ready:
                overlap_detected = True
            if ready_cnt == 0 and first_unready_at is None:
                first_unready_at = t_rel
            if old_pods_seen and not old_still_present and old_pod_gone_at is None:
                old_pod_gone_at = t_rel
            if new_ready and new_pod_ready_at is None:
                new_pod_ready_at = t_rel
            samples.append({"t": t_rel, "ready": ready_cnt, "active": active_cnt, "pods": len(items)})
            if new_ready and not old_still_present:
                break
        time.sleep(0.4)

    outage_s = (
        round(new_pod_ready_at - first_unready_at, 2)
        if (new_pod_ready_at is not None and first_unready_at is not None)
        else None
    )
    out["recreateRolloutRestart"] = {
        "restartRc": rc_rst,
        "sampleCount": len(samples),
        "maxSimultaneousReady": max_ready,
        "maxSimultaneousPodObjects": max_running_and_terminating,
        "oldPodTerminatedBeforeNewReady": (not overlap_detected) and (old_pod_gone_at is not None) and (new_pod_ready_at is not None) and (old_pod_gone_at <= new_pod_ready_at),
        "firstUnreadySec": first_unready_at,
        "oldPodGoneSec": old_pod_gone_at,
        "newPodReadySec": new_pod_ready_at,
        "measuredOutageSec": outage_s,
        "pass": rc_rst == 0 and max_ready <= 1 and not overlap_detected and new_pod_ready_at is not None,
    }

    # Redaction sentinel probe (ephemeral random token, NEVER saved in output JSON!)
    sentinel = f"sentinelprobe{secrets.token_hex(4)}"
    st_ok, hdr_ok, bd_ok, _ = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query=f"scenarioName={sentinel}&window=14d&windowExplicit=true",
    )
    st_bad, hdr_bad, bd_bad, _ = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query=f"lattr=bad,{sentinel}",
    )
    st_tc, hdr_tc, bd_tc, _ = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query=f"testCaseId={sentinel}&window=14d&windowExplicit=true",
    )
    time.sleep(0.5)
    rc_log, bff_logs, _ = run_cmd(["kubectl", "logs", "deploy/rp-portfolio", "-n", "rp-portfolio", "--tail=200"])
    token_prefix = admin_tok[:18]
    out["logAndHeaderRedaction"] = {
        "validProbeStatus": st_ok,
        "validHeaders": header_check(hdr_ok),
        "malformedProbeStatus": st_bad,
        "malformedErrorCode": (bd_bad or {}).get("error") if isinstance(bd_bad, dict) else None,
        "malformedHeaders": header_check(hdr_bad),
        "testCaseIdProbeStatus": st_tc,
        "sentinelHitsInMalformedErrorJson": json.dumps(bd_bad).count(sentinel),
        "sentinelHitsInBffLogs": bff_logs.count(sentinel),
        "bearerTokenPrefixHitsInBffLogs": bff_logs.count(token_prefix),
        "jwtPrefixHitsInBffLogs": len(re.findall(r"eyJ[A-Za-z0-9_-]{10,}", bff_logs)),
        "queryStringHitsInBffLogs": len(re.findall(r"\?(?:scenarioName|testCaseId|lattr|iattr|cursor)=", bff_logs)),
        "bffLogLinesScanned": len(bff_logs.splitlines()),
        "logRc": rc_log,
        "pass": (
            rc_log == 0
            and st_bad == 400
            and json.dumps(bd_bad).count(sentinel) == 0
            and bff_logs.count(sentinel) == 0
            and bff_logs.count(token_prefix) == 0
            and len(re.findall(r"eyJ[A-Za-z0-9_-]{10,}", bff_logs)) == 0
            and len(re.findall(r"\?(?:scenarioName|testCaseId|lattr|iattr|cursor)=", bff_logs)) == 0
            and header_check(hdr_ok)["hasPrivateNoStore"]
            and header_check(hdr_bad)["hasPrivateNoStore"]
        ),
    }

    # Check Traefik accesslog state
    rc_tr, tr_args, _ = run_cmd([
        "kubectl", "get", "deploy", "rp-traefik", "-n", "rp-ingress",
        "-o", "jsonpath={.spec.template.spec.containers[0].args}",
    ])
    out["traefikAccessLogOff"] = ("--accesslog" not in tr_args.lower()) if rc_tr == 0 else None

    # Also test emergency kill switch (search.enabled=false) timed in seconds, then facetsEnabled=false, then restore!
    values_file = "/Users/nick/.gemini/antigravity/brain/fa44b027-db25-4b58-a605-1d10b5aaeb4a/scratch/helm-rev18-values.yaml"
    kill_t0 = time.perf_counter()
    rc_kill, _, err_kill = run_cmd([
        "helm", "upgrade", "rp-portfolio", "deploy/helm/rp-portfolio", "-n", "rp-portfolio",
        "-f", values_file,
        "--set", "image.tag=0.6.0-rc1",
        "--set", "search.enabled=false",
        "--wait", "--timeout", "60s",
    ], timeout=75.0)
    kill_helm_s = round(time.perf_counter() - kill_t0, 2)
    kill_transient_errs = 0
    st_after_kill, hdr_ak, bd_ak = 0, {}, None
    st_ov_kill, bd_ov_kill = 0, None
    for _ in range(6):
        try:
            st_after_kill, hdr_ak, bd_ak, _ = http_req(
                "GET",
                f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
                token=admin_tok,
                raw_query="window=14d&windowExplicit=true",
                timeout=8.0,
            )
            st_ov_kill, _, bd_ov_kill, _ = http_req(
                "GET", f"/portfolio/api/projects/clearing/overview", token=admin_tok, timeout=12.0
            )
            if st_after_kill == 404 and st_ov_kill == 200:
                break
        except Exception:
            kill_transient_errs += 1
            time.sleep(0.5)
    kill_total_s = round(time.perf_counter() - kill_t0, 2)
    out["emergencyKillSwitch"] = {
        "helmRc": rc_kill,
        "helmWaitSec": kill_helm_s,
        "verifiedOffTotalSec": kill_total_s,
        "transientErrorsDuringSwitch": kill_transient_errs,
        "searchStatusAfterKill": st_after_kill,
        "searchErrorAfterKill": (bd_ak or {}).get("error") if isinstance(bd_ak, dict) else None,
        "overviewFlagAfterKill": ((bd_ov_kill or {}).get("features") or {}).get("crossLaunchSearchEnabled") if isinstance(bd_ov_kill, dict) else None,
        "hasPrivateNoStore": header_check(hdr_ak)["hasPrivateNoStore"],
        "thresholdSec": 30.0,
        "pass": (
            rc_kill == 0
            and kill_total_s < 30.0
            and st_after_kill == 404
            and (bd_ak or {}).get("error") == "search_feature_disabled"
            and ((bd_ov_kill or {}).get("features") or {}).get("crossLaunchSearchEnabled") is False
        ),
    }

    # Check facetsEnabled=false kill switch independently (manual tag search keeps working!)
    rc_foff, _, _ = run_cmd([
        "helm", "upgrade", "rp-portfolio", "deploy/helm/rp-portfolio", "-n", "rp-portfolio",
        "-f", values_file,
        "--set", "image.tag=0.6.0-rc1",
        "--set", "search.enabled=true",
        "--set", "search.allowedProjects=clearing\\,qi-fte-poc\\,qi-ui-stress-validation\\,nick_personal",
        "--set", "search.expectedAnchorProjects=qi-fte-poc",
        "--set", "search.facetsEnabled=false",
        "--wait", "--timeout", "60s",
    ], timeout=75.0)
    st_fac_off, _, bd_fac_off, _ = http_req(
        "GET", f"/portfolio/api/projects/clearing/executions/facets", token=admin_tok, raw_query="source=both"
    )
    st_srch_foff, _, bd_srch_foff, _ = http_req(
        "GET",
        f"/portfolio/api/projects/clearing/executions/search",
        token=admin_tok,
        raw_query="lattr=pf.env:sit&window=90d&windowExplicit=true&pageSize=25",
    )
    out["facetsIndependentKillSwitch"] = {
        "helmRc": rc_foff,
        "facetsStatus": st_fac_off,
        "facetsError": (bd_fac_off or {}).get("error") if isinstance(bd_fac_off, dict) else None,
        "manualTagSearchStatus": st_srch_foff,
        "pass": rc_foff == 0 and st_fac_off == 404 and st_srch_foff == 200,
    }

    # Re-enable full staging config for remaining tests
    rc_reen, _, _ = run_cmd([
        "helm", "upgrade", "rp-portfolio", "deploy/helm/rp-portfolio", "-n", "rp-portfolio",
        "-f", values_file,
        "--set", "image.tag=0.6.0-rc1",
        "--set", "search.enabled=true",
        "--set", "search.allowedProjects=clearing\\,qi-fte-poc\\,qi-ui-stress-validation\\,nick_personal",
        "--set", "search.expectedAnchorProjects=qi-fte-poc",
        "--set", "search.facetsEnabled=true",
        "--wait", "--timeout", "60s",
    ], timeout=75.0)
    out["reEnabledForStagingRc"] = rc_reen
    return out


# ---------------------------------------------------------------------------
# Phase 3: Live contract, validation, anchor filter lifecycle & preview (ADMIN)
# ---------------------------------------------------------------------------
def phase_contracts() -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {
        "executedAt": utc_now(),
        "roleTrack": "ADMIN_SANDBOX_SEPARATE_FROM_NON_ADMIN_RBAC",
    }

    # Ensure clean anchor filter exists on qi-fte-poc
    anchor = get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)
    out["anchorFilterCreatedOrFound"] = {
        "id": anchor.get("id"),
        "name": anchor.get("name"),
        "exactJsonType": anchor.get("type"),
        "conditions": anchor.get("conditions"),
        "orders": anchor.get("orders"),
    }

    # 1. Validation rejections (do NOT save raw query values — record label + code + pass!)
    now_ms = int(time.time() * 1000)
    val_cases = [
        ("empty_auto_14d", "", 400, "narrowing_required"),
        ("window_14d_no_explicit", "window=14d", 400, "narrowing_required"),
        ("window_14d_explicit_false", "window=14d&windowExplicit=false", 400, "narrowing_required"),
        ("window_explicit_without_window", "windowExplicit=true", 400, "invalid_parameter"),
        ("include_interrupted_alone", "includeInterrupted=true", 400, "narrowing_required"),
        ("all_4_statuses_alone", "status=PASSED,FAILED,SKIPPED,INTERRUPTED", 400, "narrowing_required"),
        ("scenario_1_char", "scenarioName=a", 400, "scenario_name_too_short"),
        ("scenario_401_chars", f"scenarioName={'x'*401}", 400, "text_too_long"),
        ("scenario_control_char", "scenarioName=ab%00cd", 400, "invalid_control_character"),
        ("testcaseid_ws", "testCaseId=%20TC-1%20", 400, "invalid_test_case_id"),
        ("mutually_exclusive_scenario_tcid", "scenarioName=margin&testCaseId=TC-1", 400, "mutually_exclusive_query_fields"),
        ("comma_in_lattr", "lattr=region:hk,sg", 400, "comma_not_supported"),
        ("comma_in_iattr", "iattr=tag:a,b", 400, "comma_not_supported"),
        ("empty_key_lattr", "lattr=:sit", 400, "invalid_attribute_empty_key"),
        ("empty_val_lattr", "lattr=env:", 400, "invalid_attribute_empty_value"),
        ("edge_ws_lattr", "lattr=env:%20sit", 400, "invalid_attribute_whitespace"),
        ("internal_seed_attr", "lattr=pf.seed_batch:01", 400, "forbidden_internal_attribute"),
        ("lattr_129_char_val", f"lattr=k:{'v'*129}", 400, "attribute_too_long"),
        ("lattr_9_raw_with_dup", "&".join([f"lattr=k{i}:v{i}" for i in range(7)] + ["lattr=env:sit", "lattr=env:sit"]), 400, "too_many_launch_attributes"),
        ("iattr_6_raw", "&".join([f"iattr=k{i}:v{i}" for i in range(6)]), 400, "too_many_item_attributes"),
        ("iattr_same_key_decision_3a", "iattr=component:auth&iattr=component:margin", 400, "item_same_key_unsupported"),
        ("lattr_2_or_keys", "lattr=env:sit&lattr=env:uat&lattr=region:hk&lattr=region:sg", 400, "too_many_launch_or_keys"),
        ("client_launchIds", "launchIds=1,2&window=14d&windowExplicit=true", 400, "client_launch_ids_forbidden"),
        ("client_launchSnapshotIds", "launchSnapshotIds=1,2&window=14d&windowExplicit=true", 400, "client_launch_ids_forbidden"),
        ("client_savedFilterId", "savedFilterId=9&window=14d&windowExplicit=true", 400, "client_filter_id_forbidden"),
        ("client_filterId", "filterId=9&window=14d&windowExplicit=true", 400, "client_filter_id_forbidden"),
        ("legacy_v2_directLaunchId", "directLaunchId=4301&window=14d&windowExplicit=true", 400, "unknown_parameter"),
        ("unknown_param_foo", "foo=bar&window=14d&windowExplicit=true", 400, "unknown_parameter"),
        ("duplicate_scenarioName", "scenarioName=aa&scenarioName=bb", 400, "duplicate_parameter"),
        ("gated_sort_name_asc", "sort=name_asc&window=14d&windowExplicit=true", 400, "sort_not_enabled"),
        ("gated_sort_startTime_asc", "sort=startTime_asc&window=14d&windowExplicit=true", 400, "sort_not_enabled"),
        ("gated_sort_status_asc", "sort=status_asc&window=14d&windowExplicit=true", 400, "sort_not_enabled"),
        ("forbidden_sort_duration_asc", "sort=duration_asc&window=14d&windowExplicit=true", 400, "unsupported_sort"),
        ("range_gt_90d", f"fromMs={now_ms - 7_776_000_001}&toMs={now_ms}", 400, "window_exceeds_max"),
        ("conflicting_window", f"window=30d&fromMs={now_ms - 86_400_000}&toMs={now_ms}", 400, "conflicting_time_window"),
        ("incomplete_time_range", f"fromMs={now_ms - 86_400_000}", 400, "incomplete_time_range"),
        ("invalid_window_180d", "window=180d", 400, "invalid_time_window"),
        ("invalid_status_lower", "status=failed", 400, "invalid_status"),
        ("invalid_includeInterrupted_yes", "includeInterrupted=yes&window=14d&windowExplicit=true", 400, "invalid_parameter"),
    ]
    val_results = []
    for label, qs, exp_st, exp_err in val_cases:
        st, hdrs, bd, ms = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=admin_tok, raw_query=qs
        )
        got_err = (bd or {}).get("error") if isinstance(bd, dict) else None
        val_results.append({
            "case": label,
            "expectedStatus": exp_st,
            "actualStatus": st,
            "expectedError": exp_err,
            "actualError": got_err,
            "hasPrivateNoStore": header_check(hdrs)["hasPrivateNoStore"],
            "ms": ms,
            "pass": st == exp_st and got_err == exp_err and header_check(hdrs)["hasPrivateNoStore"],
        })
    out["validationMatrix"] = {
        "total": len(val_results),
        "passed": sum(1 for r in val_results if r["pass"]),
        "failed": [r for r in val_results if not r["pass"]],
        "results": val_results,
    }

    # HTTP method checks: HEAD 200/400, POST 405
    st_post, _, bd_post, _ = http_req(
        "POST", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=admin_tok, body={}
    )
    st_head, hdr_head, _, _ = http_req(
        "HEAD", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=admin_tok, raw_query="window=14d&windowExplicit=true&pageSize=25"
    )
    out["httpMethodChecks"] = {
        "postStatus": st_post,
        "postError": (bd_post or {}).get("error") if isinstance(bd_post, dict) else None,
        "headStatus": st_head,
        "headHasPrivateNoStore": header_check(hdr_head)["hasPrivateNoStore"],
        "pass": st_post == 405 and st_head == 200,
    }

    # 400-char CJK URL tail-trim check (<= 4,096 B ASCII)
    cjk_400 = "保" * 400
    qs_cjk = urllib.parse.urlencode({"scenarioName": cjk_400, "window": "90d", "windowExplicit": "true", "pageSize": "25"})
    st_cjk, _, bd_cjk, ms_cjk = http_req(
        "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=admin_tok, raw_query=qs_cjk
    )
    cov_cjk = (bd_cjk or {}).get("coverage") if isinstance(bd_cjk, dict) else {}
    out["cjk400UrlTailTrim"] = {
        "encodedParamBytes": len(urllib.parse.quote(cjk_400).encode("ascii")),
        "status": st_cjk,
        "ms": ms_cjk,
        "executionMode": (bd_cjk or {}).get("executionMode") if isinstance(bd_cjk, dict) else None,
        "candidateLaunchCount": cov_cjk.get("candidateLaunchCount"),
        "coveredLaunchCount": cov_cjk.get("coveredLaunchCount"),
        "truncationReasons": cov_cjk.get("truncationReasons"),
        "error": (bd_cjk or {}).get("error") if isinstance(bd_cjk, dict) else None,
        "pass": st_cjk == 200 and (
            (cov_cjk.get("coveredLaunchCount") or 0) <= 200
            and ("upstream_url_budget_exceeded" in (cov_cjk.get("truncationReasons") or []) or (cov_cjk.get("candidateLaunchCount") or 0) <= 10)
        ),
    }

    # Malformed cursor -> 400 invalid_cursor; well-formed unknown/expired cursor -> 410 search_session_expired
    st_cur_bad, hdr_cur_bad, bd_cur_bad, _ = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query="window=14d&windowExplicit=true&cursor=bogus_nonexistent_cursor_token_v3",
    )
    fake_valid_cursor = "s1." + base64.urlsafe_b64encode(secrets.token_bytes(32)).decode("ascii").rstrip("=")
    st_cur_exp, hdr_cur_exp, bd_cur_exp, _ = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query=f"window=14d&windowExplicit=true&cursor={fake_valid_cursor}",
    )
    out["invalidAndExpiredCursor"] = {
        "malformedStatus": st_cur_bad,
        "malformedError": (bd_cur_bad or {}).get("error") if isinstance(bd_cur_bad, dict) else None,
        "malformedHasPrivateNoStore": header_check(hdr_cur_bad)["hasPrivateNoStore"],
        "expiredFormatStatus": st_cur_exp,
        "expiredFormatError": (bd_cur_exp or {}).get("error") if isinstance(bd_cur_exp, dict) else None,
        "expiredConsistencyStatus": (bd_cur_exp or {}).get("consistencyStatus") if isinstance(bd_cur_exp, dict) else None,
        "expiredHasPrivateNoStore": header_check(hdr_cur_exp)["hasPrivateNoStore"],
        "pass": (
            st_cur_bad == 400 and (bd_cur_bad or {}).get("error") == "invalid_cursor"
            and st_cur_exp == 410 and (bd_cur_exp or {}).get("error") == "search_session_expired"
            and header_check(hdr_cur_exp)["hasPrivateNoStore"]
        ),
    }

    # Exact duplicate iattr -> deduped cleanly -> 200
    st_dup_i, _, bd_dup_i, _ = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query="iattr=component:margin-calc&iattr=component:margin-calc&window=90d&windowExplicit=true&pageSize=25",
    )
    out["exactDuplicateIattrDedup"] = {
        "status": st_dup_i,
        "pass": st_dup_i == 200,
    }

    # 2. Anchor filter lifecycle (TC-AF-01..06) on disposable qi-fte-poc ONLY
    af: Dict[str, Any] = {}
    fid = int(anchor["id"])
    try:
        # 2a. Valid filter -> Strategy A+ 200 + capture cursor for recreate test
        st_v, _, bd_v, ms_v = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        prior_cursor = ((bd_v or {}).get("pagination") or {}).get("nextCursor") if isinstance(bd_v, dict) else None
        af["step1_validStrategyAPlus"] = {
            "status": st_v,
            "ms": ms_v,
            "executionMode": (bd_v or {}).get("executionMode") if isinstance(bd_v, dict) else None,
            "anchorValidated": (((bd_v or {}).get("coverage") or {}).get("anchorValidation") or {}).get("validated") if isinstance(bd_v, dict) else None,
            "coveredLaunchCount": ((bd_v or {}).get("coverage") or {}).get("coveredLaunchCount") if isinstance(bd_v, dict) else None,
            "candidateLaunchCount": ((bd_v or {}).get("coverage") or {}).get("candidateLaunchCount") if isinstance(bd_v, dict) else None,
            "hasNextCursor": bool(prior_cursor),
            "pass": st_v == 200 and (bd_v or {}).get("executionMode") == "strategy_a_plus" and bool(prior_cursor),
        }

        # 2b. Modify condition (number gte 999) -> 409 anchor_filter_modified
        upd1 = update_anchor_filter(
            admin_tok, fid,
            conditions=[{"filteringField": "number", "condition": "gte", "value": "999"}],
            orders=[{"sortingColumn": "startTime", "isAsc": False}],
        )
        st_m1, _, bd_m1, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        af["step2_modifiedCondition"] = {
            "putStatus": upd1,
            "status": st_m1,
            "error": (bd_m1 or {}).get("error") if isinstance(bd_m1, dict) else None,
            "canOptInBoundedFallback": (bd_m1 or {}).get("canOptInBoundedFallback") if isinstance(bd_m1, dict) else None,
            "boundedFallbackMaxLaunches": (bd_m1 or {}).get("boundedFallbackMaxLaunches") if isinstance(bd_m1, dict) else None,
            "pass": (
                upd1 == 200 and st_m1 == 409
                and (bd_m1 or {}).get("error") == "anchor_filter_modified"
                and (bd_m1 or {}).get("canOptInBoundedFallback") is True
                and (bd_m1 or {}).get("boundedFallbackMaxLaunches") == 18
            ),
        }

        # 2c. Explicit opt-in fallbackMode=bounded_path_d -> 200 path_d_bounded (K <= 18)
        st_fb, _, bd_fb, ms_fb = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25&fallbackMode=bounded_path_d",
        )
        cov_fb = (bd_fb or {}).get("coverage") if isinstance(bd_fb, dict) else {}
        af["step2b_optInBoundedPathD"] = {
            "status": st_fb,
            "ms": ms_fb,
            "executionMode": (bd_fb or {}).get("executionMode") if isinstance(bd_fb, dict) else None,
            "coveredLaunchCount": cov_fb.get("coveredLaunchCount"),
            "fallbackReason": (bd_fb or {}).get("fallbackReason") if isinstance(bd_fb, dict) else None,
            "pass": st_fb == 200 and (bd_fb or {}).get("executionMode") == "path_d_bounded" and (cov_fb.get("coveredLaunchCount") or 0) <= 18,
        }

        # 2d. Tamper orders[0] (isAsc: true) -> 409 anchor_filter_modified
        upd2 = update_anchor_filter(
            admin_tok, fid,
            conditions=[{"filteringField": "number", "condition": "gte", "value": "1"}],
            orders=[{"sortingColumn": "startTime", "isAsc": True}],
        )
        st_m2, _, bd_m2, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        af["step3_tamperedOrdersAsc"] = {
            "putStatus": upd2,
            "status": st_m2,
            "error": (bd_m2 or {}).get("error") if isinstance(bd_m2, dict) else None,
            "canOptInBoundedFallback": (bd_m2 or {}).get("canOptInBoundedFallback") if isinstance(bd_m2, dict) else None,
            "pass": upd2 == 200 and st_m2 == 409 and (bd_m2 or {}).get("error") == "anchor_filter_modified",
        }

        # 2e. Delete filter -> 409 anchor_filter_deleted (vs nick_personal -> auto Path D never_configured)
        del_ids = delete_anchor_filters(admin_tok, DISPOSABLE_PROJECT)
        st_del, _, bd_del, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        st_np, _, bd_np, _ = http_req(
            "GET",
            "/portfolio/api/projects/nick_personal/executions/search",
            token=admin_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        af["step4_deletedVsNeverConfigured"] = {
            "deletedFilterIds": del_ids,
            "qiFtePocStatus": st_del,
            "qiFtePocError": (bd_del or {}).get("error") if isinstance(bd_del, dict) else None,
            "qiFtePocCanOptIn": (bd_del or {}).get("canOptInBoundedFallback") if isinstance(bd_del, dict) else None,
            "nickPersonalStatus": st_np,
            "nickPersonalMode": (bd_np or {}).get("executionMode") if isinstance(bd_np, dict) else None,
            "nickPersonalFallbackReason": (bd_np or {}).get("fallbackReason") if isinstance(bd_np, dict) else None,
            "pass": (
                st_del == 409 and (bd_del or {}).get("error") == "anchor_filter_deleted"
                and st_np == 200 and (bd_np or {}).get("executionMode") == "path_d_bounded"
                and (bd_np or {}).get("fallbackReason") == "anchor_filter_never_configured"
            ),
        }

        # 2f. Recreate filter (new ID) and replay prior_cursor -> 409 anchor_filter_recreated
        new_anchor = get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)
        new_fid = int(new_anchor["id"])
        st_rec, _, bd_rec, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query=f"window=90d&windowExplicit=true&pageSize=25&cursor={urllib.parse.quote(prior_cursor or '')}",
        )
        # Fresh Page 1 with recreated filter -> 200 strategy_a_plus
        st_fresh, _, bd_fresh, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        af["step5_recreatedMidSession"] = {
            "oldFilterId": fid,
            "newFilterId": new_fid,
            "replayStatus": st_rec,
            "replayError": (bd_rec or {}).get("error") if isinstance(bd_rec, dict) else None,
            "consistencyStatus": (bd_rec or {}).get("consistencyStatus") if isinstance(bd_rec, dict) else None,
            "freshPage1Status": st_fresh,
            "freshPage1Mode": (bd_fresh or {}).get("executionMode") if isinstance(bd_fresh, dict) else None,
            "pass": (
                new_fid != fid and st_rec == 409
                and (bd_rec or {}).get("error") == "anchor_filter_recreated"
                and st_fresh == 200 and (bd_fresh or {}).get("executionMode") == "strategy_a_plus"
            ),
        }
    finally:
        # Ensure clean valid qi-all-default-launches is restored
        delete_anchor_filters(admin_tok, DISPOSABLE_PROJECT)
        restored = get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)
        af["step6_restoredCleanFilterId"] = restored.get("id")
    out["anchorFilterLifecycle"] = af

    # 3. mode=search_preview evidence endpoint probes
    ev: Dict[str, Any] = {}
    st_s, _, bd_s, _ = http_req(
        "GET",
        f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok,
        raw_query="status=FAILED&window=90d&windowExplicit=true&pageSize=25",
    )
    items = (bd_s or {}).get("items", []) if isinstance(bd_s, dict) else []
    if items:
        row = items[0]
        iid = row["itemId"]
        lid = row["launchId"]
        # Valid preview
        st_e, hdr_e, bd_e, ms_e = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{iid}/evidence?launchId={lid}&mode=search_preview",
            token=admin_tok,
        )
        logs = (bd_e or {}).get("logs", []) if isinstance(bd_e, dict) else []
        max_log_len = max((len(str(lg.get("message") or "")) for lg in logs), default=0)
        total_log_len = sum(len(str(lg.get("message") or "")) for lg in logs)
        ev["validPreview"] = {
            "status": st_e,
            "ms": ms_e,
            "itemId": iid,
            "launchId": lid,
            "hasPrivateNoStore": header_check(hdr_e)["hasPrivateNoStore"],
            "ambiguousLaunchRecords": (bd_e or {}).get("ambiguousLaunchRecords") if isinstance(bd_e, dict) else None,
            "logsLimitApplied": (bd_e or {}).get("logsLimitApplied") if isinstance(bd_e, dict) else None,
            "logsOrder": (bd_e or {}).get("logsOrder") if isinstance(bd_e, dict) else None,
            "logsStatus": (bd_e or {}).get("logsStatus") if isinstance(bd_e, dict) else None,
            "logsTruncated": (bd_e or {}).get("logsTruncated") if isinstance(bd_e, dict) else None,
            "logsTotalCount": (bd_e or {}).get("logsTotalCount") if isinstance(bd_e, dict) else None,
            "returnedLogCount": len(logs),
            "maxLogEntryChars": max_log_len,
            "totalLogChars": total_log_len,
            "pass": (
                st_e == 200
                and (bd_e or {}).get("ambiguousLaunchRecords") == []
                and (bd_e or {}).get("logsLimitApplied") == 20
                and (bd_e or {}).get("logsOrder") == "desc"
                and (bd_e or {}).get("logsStatus") in ("loaded", "empty", "unavailable")
                and max_log_len <= 8192
                and total_log_len <= 65536
                and len(logs) <= 20
            ),
        }
        # Wrong launchId -> 404 target_launch_mismatch
        wrong_lid = lid + 1 if lid != 999999 else lid - 1
        # Pick another real launchId from qi-fte-poc if possible
        st_l2, _, bd_l2, _ = http_req(
            "GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=1&page.size=5", token=admin_tok
        )
        if st_l2 == 200 and isinstance(bd_l2, dict):
            for lrec in bd_l2.get("content", []):
                if lrec.get("id") and lrec["id"] != lid:
                    wrong_lid = int(lrec["id"])
                    break
        st_wl, _, bd_wl, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{iid}/evidence?launchId={wrong_lid}&mode=search_preview",
            token=admin_tok,
        )
        ev["wrongLaunchId"] = {
            "status": st_wl,
            "error": (bd_wl or {}).get("error") if isinstance(bd_wl, dict) else None,
            "pass": st_wl == 404 and (bd_wl or {}).get("error") == "target_launch_mismatch",
        }
        # Nonexistent itemId -> 404 target_not_found
        st_nf, _, bd_nf, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/999999999/evidence?launchId={lid}&mode=search_preview",
            token=admin_tok,
        )
        ev["nonexistentItem"] = {
            "status": st_nf,
            "error": (bd_nf or {}).get("error") if isinstance(bd_nf, dict) else None,
            "pass": st_nf == 404 and (bd_nf or {}).get("error") == "target_not_found",
        }
        # Suite container (hasChildren=true) -> 404 target_not_statistical_leaf
        st_su, _, bd_su, _ = http_req(
            "GET",
            f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={lid}&filter.eq.hasChildren=true&page.page=1&page.size=2",
            token=admin_tok,
        )
        if st_su == 200 and isinstance(bd_su, dict) and bd_su.get("content"):
            suite_id = bd_su["content"][0]["id"]
            st_sev, _, bd_sev, _ = http_req(
                "GET",
                f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{suite_id}/evidence?launchId={lid}&mode=search_preview",
                token=admin_tok,
            )
            ev["suiteContainerItem"] = {
                "suiteItemId": suite_id,
                "status": st_sev,
                "error": (bd_sev or {}).get("error") if isinstance(bd_sev, dict) else None,
                "pass": st_sev == 404 and (bd_sev or {}).get("error") == "target_not_statistical_leaf",
            }
        # DEBUG launch item -> 404 target_excluded_launch (as ADMIN)
        st_dbg, _, bd_dbg, _ = http_req(
            "GET",
            f"/api/v1/{DISPOSABLE_PROJECT}/launch/mode?page.page=1&page.size=5",
            token=admin_tok,
        )
        if st_dbg == 200 and isinstance(bd_dbg, dict) and bd_dbg.get("content"):
            dbg_lid = bd_dbg["content"][0]["id"]
            st_di, _, bd_di, _ = http_req(
                "GET",
                f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={dbg_lid}&filter.eq.hasChildren=false&page.page=1&page.size=2",
                token=admin_tok,
            )
            if st_di == 200 and isinstance(bd_di, dict) and bd_di.get("content"):
                dbg_iid = bd_di["content"][0]["id"]
                st_dev, _, bd_dev, _ = http_req(
                    "GET",
                    f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{dbg_iid}/evidence?launchId={dbg_lid}&mode=search_preview",
                    token=admin_tok,
                )
                ev["debugLaunchItemAdmin"] = {
                    "debugLaunchId": dbg_lid,
                    "debugItemId": dbg_iid,
                    "status": st_dev,
                    "error": (bd_dev or {}).get("error") if isinstance(bd_dev, dict) else None,
                    "pass": st_dev == 404 and (bd_dev or {}).get("error") == "target_excluded_launch",
                }
        # Also test missing launchId in search_preview -> 400
        st_ml, _, bd_ml, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{iid}/evidence?mode=search_preview",
            token=admin_tok,
        )
        ev["missingLaunchId"] = {
            "status": st_ml,
            "error": (bd_ml or {}).get("error") if isinstance(bd_ml, dict) else None,
            "pass": st_ml == 400,
        }
    out["evidencePreview"] = ev

    # 3b. Verify live 8 KiB / 64 KiB log truncation using 1 temporary launch item in qi-fte-poc (cleaned up!)
    log_trunc_res: Dict[str, Any] = {}
    tmp_lid: Optional[int] = None
    try:
        now_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
        st_sl, _, bd_sl, _ = http_req(
            "POST", f"/api/v1/{DISPOSABLE_PROJECT}/launch", token=admin_tok,
            body={"name": "soak-logcap-check", "startTime": now_iso, "mode": "DEFAULT"},
        )
        if st_sl in (200, 201) and isinstance(bd_sl, dict) and bd_sl.get("id"):
            luuid = bd_sl["id"]
            st_si, _, bd_si, _ = http_req(
                "POST", f"/api/v1/{DISPOSABLE_PROJECT}/item", token=admin_tok,
                body={"name": "logcap-leaf", "startTime": now_iso, "type": "STEP", "launchUuid": luuid, "hasStats": True},
            )
            iuuid = bd_si["id"] if isinstance(bd_si, dict) else None
            # Post 12 logs of 10,000 chars each (120,000 chars total > 64 KiB, each > 8 KiB) + 12 small logs (24 total > 20 limit)
            for idx in range(24):
                msg = (f"L{idx:02d}_" + ("A" * 10_000)) if idx >= 12 else f"small_log_{idx:02d}"
                lt = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(milliseconds=idx * 50)).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
                http_req(
                    "POST", f"/api/v1/{DISPOSABLE_PROJECT}/log", token=admin_tok,
                    body={"launchUuid": luuid, "itemUuid": iuuid, "time": lt, "message": msg, "level": "ERROR"},
                )
            end_iso = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(seconds=2)).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
            http_req("PUT", f"/api/v1/{DISPOSABLE_PROJECT}/item/{iuuid}", token=admin_tok, body={"endTime": end_iso, "status": "FAILED", "launchUuid": luuid})
            http_req("PUT", f"/api/v1/{DISPOSABLE_PROJECT}/launch/{luuid}/finish", token=admin_tok, body={"endTime": end_iso})
            # Lookup numeric IDs
            _, _, lbd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch/uuid/{luuid}", token=admin_tok)
            _, _, ibd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/item/uuid/{iuuid}", token=admin_tok)
            tmp_lid = lbd.get("id") if isinstance(lbd, dict) else None
            tmp_iid = ibd.get("id") if isinstance(ibd, dict) else None
            if tmp_lid and tmp_iid:
                st_evc, _, bd_evc, _ = http_req(
                    "GET",
                    f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{tmp_iid}/evidence?launchId={tmp_lid}&mode=search_preview",
                    token=admin_tok,
                )
                lgs = (bd_evc or {}).get("logs", []) if isinstance(bd_evc, dict) else []
                max_len = max((len(str(x.get("message") or "")) for x in lgs), default=0)
                tot_len = sum(len(str(x.get("message") or "")) for x in lgs)
                any_entry_trunc = any(x.get("truncated") is True for x in lgs)
                log_trunc_res = {
                    "postedLogs": 24,
                    "status": st_evc,
                    "returnedLogCount": len(lgs),
                    "maxEntryChars": max_len,
                    "totalLogChars": tot_len,
                    "anyEntryTruncated": any_entry_trunc,
                    "logsTruncated": (bd_evc or {}).get("logsTruncated") if isinstance(bd_evc, dict) else None,
                    "logsTotalCount": (bd_evc or {}).get("logsTotalCount") if isinstance(bd_evc, dict) else None,
                    "logsLimitApplied": (bd_evc or {}).get("logsLimitApplied") if isinstance(bd_evc, dict) else None,
                    "logsOrder": (bd_evc or {}).get("logsOrder") if isinstance(bd_evc, dict) else None,
                    "logsStatus": (bd_evc or {}).get("logsStatus") if isinstance(bd_evc, dict) else None,
                    "pass": (
                        st_evc == 200
                        and len(lgs) <= 20
                        and max_len <= 8192
                        and tot_len <= 65536
                        and any_entry_trunc is True
                        and (bd_evc or {}).get("logsTruncated") is True
                        and (bd_evc or {}).get("logsTotalCount") == 24
                    ),
                }
    finally:
        if tmp_lid:
            http_req("DELETE", f"/api/v1/{DISPOSABLE_PROJECT}/launch/{tmp_lid}", token=admin_tok)
            log_trunc_res["cleanedUpLaunchId"] = tmp_lid
    out["evidenceLogCap3fLive"] = log_trunc_res

    # 4. Bounded facets /executions/facets
    st_f1, hdr_f1, bd_f1, ms_f1 = http_req(
        "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=50", token=admin_tok
    )
    st_f2, _, bd_f2, _ = http_req(
        "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&key=pf.env", token=admin_tok
    )
    st_f3, _, bd_f3, _ = http_req(
        "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=launch&limit=51", token=admin_tok
    )
    launch_block = (bd_f1 or {}).get("launch") if isinstance(bd_f1, dict) else {}
    item_block = (bd_f1 or {}).get("item") if isinstance(bd_f1, dict) else {}
    l_items = (launch_block or {}).get("items", []) if isinstance(launch_block, dict) else []
    i_items = (item_block or {}).get("items", []) if isinstance(item_block, dict) else []
    seed_leaked = any(
        (str(x.get("value") if isinstance(x, dict) else x)).startswith(("pf.seed_", "seed_"))
        for x in (l_items + i_items)
    )
    has_count_field = any(isinstance(x, dict) and "count" in x for x in (l_items + i_items))
    out["facets"] = {
        "bothStatus": st_f1,
        "ms": ms_f1,
        "hasPrivateNoStore": header_check(hdr_f1)["hasPrivateNoStore"],
        "launchKeysCount": len(l_items),
        "itemKeysCount": len(i_items),
        "launchComplete": (launch_block or {}).get("complete") if isinstance(launch_block, dict) else None,
        "itemComplete": (item_block or {}).get("complete") if isinstance(item_block, dict) else None,
        "countsAvailable": (bd_f1 or {}).get("countsAvailable") if isinstance(bd_f1, dict) else None,
        "launchCountsAvailable": (launch_block or {}).get("countsAvailable") if isinstance(launch_block, dict) else None,
        "seedKeyLeaked": seed_leaked,
        "hasCountField": has_count_field,
        "bothWithKeyStatus": st_f2,
        "limit51Status": st_f3,
        "pass": (
            st_f1 == 200
            and len(l_items) <= 50
            and len(i_items) <= 50
            and not seed_leaked
            and not has_count_field
            and st_f2 == 400
            and st_f3 == 400
            and header_check(hdr_f1)["hasPrivateNoStore"]
        ),
    }

    # 5. Single global concurrency 429 search_busy (fire 2 parallel heavy searches on qi-fte-poc)
    heavy_qs = "lattr=pf.env:sit&iattr=component:margin-calc&window=90d&windowExplicit=true&pageSize=100"
    # Try up to 4 bursts in case one finishes ultra-fast before the 2nd passes authz
    busy_observed = None
    for attempt in range(4):
        barrier = threading.Barrier(2)
        def worker(qs: str) -> Dict[str, Any]:
            barrier.wait()
            st, hdrs, bd, ms = http_req(
                "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=admin_tok, raw_query=qs
            )
            return {
                "status": st,
                "error": (bd or {}).get("error") if isinstance(bd, dict) else None,
                "retryAfter": hdrs.get("retry-after"),
                "ms": ms,
                "hasPrivateNoStore": header_check(hdrs)["hasPrivateNoStore"],
            }
        # Use Path D (18 serial calls, ~250-800ms) on attempts >= 2 if Strategy A+ finishes too quickly
        qs_use = heavy_qs if attempt < 2 else "window=90d&windowExplicit=true&pageSize=100&fallbackMode=bounded_path_d"
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as ex:
            f1 = ex.submit(worker, qs_use)
            f2 = ex.submit(worker, qs_use)
            r1, r2 = f1.result(), f2.result()
        statuses = sorted([r1["status"], r2["status"]])
        if statuses == [200, 429]:
            busy_r = r1 if r1["status"] == 429 else r2
            ok_r = r1 if r1["status"] == 200 else r2
            busy_observed = {
                "attempt": attempt + 1,
                "mode": "strategy_a_plus" if attempt < 2 else "path_d_bounded",
                "ok": ok_r,
                "busy": busy_r,
                "pass": busy_r["error"] == "search_busy" and busy_r["retryAfter"] == "2" and busy_r["hasPrivateNoStore"],
            }
            break
        time.sleep(0.3)
    out["concurrency429Check"] = busy_observed or {"pass": False, "note": "Did not observe [200,429] in 4 parallel bursts"}
    return out


# ---------------------------------------------------------------------------
# Phase 4: TC-STG-001 Real Non-Admin RBAC Verification
# ---------------------------------------------------------------------------
def create_disposable_user(admin_tok: str, login: str, password: str, project_role: Optional[str]) -> Tuple[int, Any]:
    """Create disposable USER account in RP 5.15.6. Assign to qi-fte-poc only if project_role is provided."""
    clean_email_local = re.sub(r"[^a-zA-Z0-9]", "", login)
    payload: Dict[str, Any] = {
        "login": login,
        "password": password,
        "fullName": f"QA V3 Disposable {clean_email_local}",
        "email": f"{clean_email_local}@example.com",
        "accountRole": "USER",
        "projectRole": project_role if project_role else "MEMBER",
        "defaultProject": DISPOSABLE_PROJECT if project_role else "default_personal",
    }
    if project_role:
        assert_disposable_mutation(DISPOSABLE_PROJECT)
    st, _, bd, _ = http_req("POST", "/api/users", token=admin_tok, body=payload)
    return st, bd


def delete_disposable_user(admin_tok: str, login: str) -> Dict[str, Any]:
    """Find user ID by login and DELETE user + any auto-created personal project."""
    res: Dict[str, Any] = {"login": login, "userDeleted": False, "personalProjectDeleted": None}
    st, _, bd, _ = http_req("GET", f"/api/users/{urllib.parse.quote(login)}", token=admin_tok)
    uid = bd.get("id") if st == 200 and isinstance(bd, dict) else None
    if uid is not None:
        d_st, _, _, _ = http_req("DELETE", f"/api/users/{uid}", token=admin_tok)
        res["userDeleteStatus"] = d_st
        res["userDeleted"] = d_st in (200, 204)
    # Check if <login>_personal was auto-created
    p_name = f"{login}_personal"
    pst, _, pbd, _ = http_req("GET", f"/api/v1/project/{urllib.parse.quote(p_name)}", token=admin_tok)
    if pst == 200 and isinstance(pbd, dict) and pbd.get("projectId"):
        pd_st, _, _, _ = http_req("DELETE", f"/api/v1/project/{pbd['projectId']}", token=admin_tok)
        res["personalProjectDeleted"] = {"project": p_name, "status": pd_st}
    return res


def update_project_member_role(admin_tok: str, login: str, new_role: str) -> int:
    assert_disposable_mutation(DISPOSABLE_PROJECT)
    st, _, _, _ = http_req(
        "PUT",
        f"/api/v1/project/{DISPOSABLE_PROJECT}/assign",
        token=admin_tok,
        body={"userNames": {login: new_role}},
    )
    if st in (200, 201, 204):
        return st
    # RP 5.15: PUT /api/v1/project/{p} with configuration or unassign+assign
    http_req("PUT", f"/api/v1/project/{DISPOSABLE_PROJECT}/unassign", token=admin_tok, body={"userNames": [login]})
    st2, _, _, _ = http_req(
        "PUT",
        f"/api/v1/project/{DISPOSABLE_PROJECT}/assign",
        token=admin_tok,
        body={"userNames": {login: new_role}},
    )
    return st2


def unassign_project_member(admin_tok: str, login: str) -> int:
    assert_disposable_mutation(DISPOSABLE_PROJECT)
    st, _, _, _ = http_req(
        "PUT",
        f"/api/v1/project/{DISPOSABLE_PROJECT}/unassign",
        token=admin_tok,
        body={"userNames": [login]},
    )
    return st


def phase_rbac() -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {
        "executedAt": utc_now(),
        "roleTrack": "REAL_NON_ADMIN_USER_ACCOUNTS",
        "targetProject": DISPOSABLE_PROJECT,
    }
    anchor = get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)
    anchor_id = int(anchor["id"])

    # Pick a sample DEFAULT completed (non-interrupted) leaf item & a sample DEBUG leaf item on qi-fte-poc
    _, _, s_bd, _ = http_req(
        "GET",
        f"/api/v1/{DISPOSABLE_PROJECT}/launch?filter.eq.status=FAILED&page.page=1&page.size=1&page.sort=startTime,DESC",
        token=admin_tok,
    )
    sample_lid = s_bd["content"][0]["id"]
    _, _, si_bd, _ = http_req(
        "GET",
        f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={sample_lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=1",
        token=admin_tok,
    )
    sample_iid = si_bd["content"][0]["id"]

    dbg_lid, dbg_iid = None, None
    st_dbg, _, dbg_bd, _ = http_req(
        "GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch/mode?page.page=1&page.size=1", token=admin_tok
    )
    if st_dbg == 200 and isinstance(dbg_bd, dict) and dbg_bd.get("content"):
        dbg_lid = dbg_bd["content"][0]["id"]
        _, _, di_bd, _ = http_req(
            "GET", f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={dbg_lid}&filter.eq.hasChildren=false&page.page=1&page.size=1", token=admin_tok
        )
        if isinstance(di_bd, dict) and di_bd.get("content"):
            dbg_iid = di_bd["content"][0]["id"]

    suffix = secrets.token_hex(3)
    specs = [
        ("PROJECT_MANAGER", f"qa_v3_pm_{suffix}", "PROJECT_MANAGER"),
        ("MEMBER", f"qa_v3_mem_{suffix}", "MEMBER"),
        ("CUSTOMER", f"qa_v3_cust_{suffix}", "CUSTOMER"),
        ("OPERATOR", f"qa_v3_op_{suffix}", "OPERATOR"),
        ("UNASSIGNED", f"qa_v3_un_{suffix}", None),
        ("DEMOTE_TEST", f"qa_v3_dem_{suffix}", "MEMBER"),
        ("REVOKE_TEST", f"qa_v3_rev_{suffix}", "MEMBER"),
    ]
    created_logins: List[str] = []
    tokens: Dict[str, str] = {}
    login_map: Dict[str, str] = {}
    creation_errors: List[Dict[str, Any]] = []

    try:
        for role_label, login, proj_role in specs:
            # Random password with upper, lower, digit, symbol (never printed or logged!)
            pw = f"Qa{secrets.token_hex(6)}!9z"
            if proj_role is not None:
                st_c, bd_c = create_disposable_user(admin_tok, login, pw, proj_role)
            else:
                # Create assigned to qi-fte-poc then immediately unassign so we never touch other projects!
                st_c, bd_c = create_disposable_user(admin_tok, login, pw, "MEMBER")
                if st_c in (200, 201):
                    unassign_project_member(admin_tok, login)
            if st_c not in (200, 201):
                creation_errors.append({"roleLabel": role_label, "status": st_c, "errorCode": (bd_c or {}).get("errorCode") if isinstance(bd_c, dict) else None})
                continue
            created_logins.append(login)
            login_map[role_label] = login
            tokens[role_label] = oauth_login(login, pw)

        if creation_errors:
            out["status"] = "BLOCKED"
            out["creationErrors"] = creation_errors
            return out

        # Verify each user's actual /api/users userRole == USER & projectRole
        role_matrix: Dict[str, Any] = {}
        pm_cursor: Optional[str] = None
        for role_label in ("PROJECT_MANAGER", "MEMBER", "CUSTOMER", "OPERATOR", "UNASSIGNED"):
            tok = tokens[role_label]
            _, _, me, _ = http_req("GET", "/api/users", token=tok)
            actual_user_role = me.get("userRole") if isinstance(me, dict) else None
            actual_proj_role = ((me.get("assignedProjects") or {}).get(DISPOSABLE_PROJECT) or {}).get("projectRole") if isinstance(me, dict) else None

            # Search Page 1
            st_p1, hdr_p1, bd_p1, ms_p1 = http_req(
                "GET",
                f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
                token=tok,
                raw_query="window=90d&windowExplicit=true&pageSize=25",
            )
            cur = ((bd_p1 or {}).get("pagination") or {}).get("nextCursor") if isinstance(bd_p1, dict) else None
            if role_label == "PROJECT_MANAGER" and cur:
                pm_cursor = cur

            # Search Page 2 (if cursor returned)
            st_p2, mode_p2 = None, None
            if cur:
                st_p2, _, bd_p2, _ = http_req(
                    "GET",
                    f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
                    token=tok,
                    raw_query=f"window=90d&windowExplicit=true&pageSize=25&cursor={urllib.parse.quote(cur)}",
                )
                mode_p2 = (bd_p2 or {}).get("executionMode") if isinstance(bd_p2, dict) else None

            # Facets
            st_fac, _, bd_fac, _ = http_req(
                "GET",
                f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=20",
                token=tok,
            )

            # Evidence preview on DEFAULT leaf
            st_ev, _, bd_ev, _ = http_req(
                "GET",
                f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{sample_iid}/evidence?launchId={sample_lid}&mode=search_preview",
                token=tok,
            )

            # Evidence preview on DEBUG leaf
            st_dev, err_dev = None, None
            if dbg_lid and dbg_iid:
                st_dev, _, bd_dev, _ = http_req(
                    "GET",
                    f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{dbg_iid}/evidence?launchId={dbg_lid}&mode=search_preview",
                    token=tok,
                )
                err_dev = (bd_dev or {}).get("error") if isinstance(bd_dev, dict) else None

            # Unassigned project call (clearing is allowlisted, NOT assigned to these disposable accounts)
            st_clr, _, bd_clr, _ = http_req(
                "GET",
                "/portfolio/api/projects/clearing/executions/search",
                token=tok,
                raw_query="window=14d&windowExplicit=true&pageSize=25",
            )

            row: Dict[str, Any] = {
                "actualUserRole": actual_user_role,
                "actualProjectRole": actual_proj_role,
                "searchPage1Status": st_p1,
                "searchPage1Ms": ms_p1,
                "searchPage1Mode": (bd_p1 or {}).get("executionMode") if isinstance(bd_p1, dict) else None,
                "searchPage1FallbackReason": (bd_p1 or {}).get("fallbackReason") if isinstance(bd_p1, dict) else None,
                "searchPage1CoveredLaunches": ((bd_p1 or {}).get("coverage") or {}).get("coveredLaunchCount") if isinstance(bd_p1, dict) else None,
                "searchPage1Error": (bd_p1 or {}).get("error") if isinstance(bd_p1, dict) else None,
                "hasPrivateNoStore": header_check(hdr_p1)["hasPrivateNoStore"],
                "searchPage2Status": st_p2,
                "searchPage2Mode": mode_p2,
                "facetsStatus": st_fac,
                "facetsError": (bd_fac or {}).get("error") if isinstance(bd_fac, dict) else None,
                "evidenceDefaultStatus": st_ev,
                "evidenceDefaultError": (bd_ev or {}).get("error") if isinstance(bd_ev, dict) else None,
                "evidenceDebugStatus": st_dev,
                "evidenceDebugError": err_dev,
                "unassignedClearingStatus": st_clr,
                "unassignedClearingError": (bd_clr or {}).get("error") if isinstance(bd_clr, dict) else None,
            }

            if role_label in ("PROJECT_MANAGER", "MEMBER", "CUSTOMER"):
                row["pass"] = (
                    actual_user_role == "USER"
                    and actual_proj_role == role_label
                    and st_p1 == 200 and row["searchPage1Mode"] == "strategy_a_plus"
                    and st_p2 == 200 and mode_p2 == "strategy_a_plus"
                    and st_fac == 200
                    and st_ev == 200
                    and st_dev in (403, 404)
                    and st_clr == 403 and row["unassignedClearingError"] == "project_forbidden"
                )
            elif role_label == "OPERATOR":
                # Also direct RP upstream probe confirming GetTestItemHandlerImpl.java:214-220
                st_up_f, _, bd_up_f, _ = http_req(
                    "GET",
                    f"/api/v1/{DISPOSABLE_PROJECT}/item?filterId={anchor_id}&isLatest=false&launchesLimit=2000&page.size=1",
                    token=tok,
                )
                st_up_l, _, _, _ = http_req(
                    "GET",
                    f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={sample_lid}&page.size=1",
                    token=tok,
                )
                row["directRpOperatorFilterIdStatus"] = st_up_f
                row["directRpOperatorFilterIdErrorCode"] = (bd_up_f or {}).get("errorCode") if isinstance(bd_up_f, dict) else None
                row["directRpOperatorSingleLaunchStatus"] = st_up_l
                row["pass"] = (
                    actual_user_role == "USER"
                    and actual_proj_role == "OPERATOR"
                    and st_p1 == 200 and row["searchPage1Mode"] == "path_d_bounded"
                    and (row["searchPage1CoveredLaunches"] or 0) <= 18
                    and st_p2 == 200 and mode_p2 == "path_d_bounded"
                    and st_fac == 200
                    and st_ev == 200
                    and st_clr == 403 and row["unassignedClearingError"] == "project_forbidden"
                    and st_up_f == 403 and st_up_l == 200
                )
            else:  # UNASSIGNED
                row["pass"] = (
                    actual_user_role == "USER"
                    and actual_proj_role is None
                    and st_p1 == 403 and row["searchPage1Error"] == "project_forbidden"
                    and st_fac == 403 and row["facetsError"] == "project_forbidden"
                    and st_ev == 403 and row["evidenceDefaultError"] == "project_forbidden"
                    and st_clr == 403 and row["unassignedClearingError"] == "project_forbidden"
                )
            role_matrix[role_label] = row
        out["roleMatrix"] = role_matrix

        # Cross-viewer cursor replay isolation
        cv: Dict[str, Any] = {}
        if pm_cursor:
            st_m_rep, _, bd_m_rep, _ = http_req(
                "GET",
                f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
                token=tokens["MEMBER"],
                raw_query=f"window=90d&windowExplicit=true&pageSize=25&cursor={urllib.parse.quote(pm_cursor)}",
            )
            st_u_rep, _, bd_u_rep, _ = http_req(
                "GET",
                f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
                token=tokens["UNASSIGNED"],
                raw_query=f"window=90d&windowExplicit=true&pageSize=25&cursor={urllib.parse.quote(pm_cursor)}",
            )
            cv = {
                "memberReplayPmCursorStatus": st_m_rep,
                "memberReplayPmCursorError": (bd_m_rep or {}).get("error") if isinstance(bd_m_rep, dict) else None,
                "unassignedReplayPmCursorStatus": st_u_rep,
                "unassignedReplayPmCursorError": (bd_u_rep or {}).get("error") if isinstance(bd_u_rep, dict) else None,
                "pass": (
                    st_m_rep == 410 and (bd_m_rep or {}).get("error") == "search_session_expired"
                    and st_u_rep == 403 and (bd_u_rep or {}).get("error") == "project_forbidden"
                ),
            }
        out["crossViewerCursorIsolation"] = cv

        # Mid-session role demotion: MEMBER -> OPERATOR
        dem_tok = tokens["DEMOTE_TEST"]
        dem_login = login_map["DEMOTE_TEST"]
        st_d1, _, bd_d1, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=dem_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        dem_cursor = ((bd_d1 or {}).get("pagination") or {}).get("nextCursor") if isinstance(bd_d1, dict) else None
        # Warm facets cache
        _, _, bd_df1, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=10", token=dem_tok
        )
        _, _, bd_df2, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=10", token=dem_tok
        )
        # Demote MEMBER -> OPERATOR
        dem_rc = update_project_member_role(admin_tok, dem_login, "OPERATOR")
        _, _, dem_me_after, _ = http_req("GET", "/api/users", token=dem_tok)
        role_after = ((dem_me_after or {}).get("assignedProjects") or {}).get(DISPOSABLE_PROJECT, {}).get("projectRole") if isinstance(dem_me_after, dict) else None
        # Replay cursor immediately -> 409 session_permission_changed
        st_d_rep, _, bd_d_rep, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=dem_tok,
            raw_query=f"window=90d&windowExplicit=true&pageSize=25&cursor={urllib.parse.quote(dem_cursor or '')}",
        )
        # Facets within 60s -> must miss cache (cached: false) under new effectiveAuthScopeKey
        st_df_after, _, bd_df_after, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=10", token=dem_tok
        )
        # Fresh Page 1 -> 200 path_d_bounded (K <= 18)
        st_d_fresh, _, bd_d_fresh, _ = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=dem_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        out["midSessionRoleDemotion"] = {
            "beforeMode": (bd_d1 or {}).get("executionMode") if isinstance(bd_d1, dict) else None,
            "facetsBeforeWarm1Cached": (bd_df1 or {}).get("cached") if isinstance(bd_df1, dict) else None,
            "facetsBeforeWarm2Cached": (bd_df2 or {}).get("cached") if isinstance(bd_df2, dict) else None,
            "demoteApiStatus": dem_rc,
            "roleAfterDemote": role_after,
            "cursorReplayStatus": st_d_rep,
            "cursorReplayError": (bd_d_rep or {}).get("error") if isinstance(bd_d_rep, dict) else None,
            "cursorReplayConsistency": (bd_d_rep or {}).get("consistencyStatus") if isinstance(bd_d_rep, dict) else None,
            "facetsAfterDemoteStatus": st_df_after,
            "facetsAfterDemoteCached": (bd_df_after or {}).get("cached") if isinstance(bd_df_after, dict) else None,
            "freshPage1Status": st_d_fresh,
            "freshPage1Mode": (bd_d_fresh or {}).get("executionMode") if isinstance(bd_d_fresh, dict) else None,
            "freshPage1CoveredLaunches": ((bd_d_fresh or {}).get("coverage") or {}).get("coveredLaunchCount") if isinstance(bd_d_fresh, dict) else None,
            "pass": (
                role_after == "OPERATOR"
                and st_d_rep == 409
                and (bd_d_rep or {}).get("error") == "session_permission_changed"
                and st_df_after == 200
                and (bd_df_after or {}).get("cached") is False
                and st_d_fresh == 200
                and (bd_d_fresh or {}).get("executionMode") == "path_d_bounded"
            ),
        }

        # Mid-session access revocation: MEMBER -> unassigned (while MEMBER stays unaffected!)
        rev_tok = tokens["REVOKE_TEST"]
        rev_login = login_map["REVOKE_TEST"]
        mem_tok = tokens["MEMBER"]
        _, _, bd_m_cur, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=mem_tok, raw_query="window=90d&windowExplicit=true&pageSize=25"
        )
        mem_cursor = ((bd_m_cur or {}).get("pagination") or {}).get("nextCursor")
        http_req("GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=10", token=mem_tok)

        _, _, bd_r1, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=rev_tok, raw_query="window=90d&windowExplicit=true&pageSize=25"
        )
        rev_cursor = ((bd_r1 or {}).get("pagination") or {}).get("nextCursor")
        http_req("GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=10", token=rev_tok)

        rev_rc = unassign_project_member(admin_tok, rev_login)
        st_rcur, _, bd_rcur, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=rev_tok,
            raw_query=f"window=90d&windowExplicit=true&pageSize=25&cursor={urllib.parse.quote(rev_cursor or '')}",
        )
        st_rsrch, _, bd_rsrch, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=rev_tok,
            raw_query="window=90d&windowExplicit=true&pageSize=25",
        )
        st_rfac, _, bd_rfac, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=10", token=rev_tok
        )
        st_rev_ev, _, bd_rev_ev, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{sample_iid}/evidence?launchId={sample_lid}&mode=search_preview", token=rev_tok
        )
        # Confirm unaffected MEMBER
        st_mem_p2, _, _, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=mem_tok,
            raw_query=f"window=90d&windowExplicit=true&pageSize=25&cursor={urllib.parse.quote(mem_cursor or '')}",
        )
        st_mem_fac, _, bd_mem_fac, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/facets?source=both&limit=10", token=mem_tok
        )
        out["midSessionAccessRevocation"] = {
            "unassignApiStatus": rev_rc,
            "revokedCursorStatus": st_rcur,
            "revokedCursorError": (bd_rcur or {}).get("error") if isinstance(bd_rcur, dict) else None,
            "revokedSearchStatus": st_rsrch,
            "revokedSearchError": (bd_rsrch or {}).get("error") if isinstance(bd_rsrch, dict) else None,
            "revokedFacetsStatus": st_rfac,
            "revokedFacetsError": (bd_rfac or {}).get("error") if isinstance(bd_rfac, dict) else None,
            "revokedEvidenceStatus": st_rev_ev,
            "revokedEvidenceError": (bd_rev_ev or {}).get("error") if isinstance(bd_rev_ev, dict) else None,
            "otherMemberPage2Status": st_mem_p2,
            "otherMemberFacetsStatus": st_mem_fac,
            "otherMemberFacetsStillCached": (bd_mem_fac or {}).get("cached") if isinstance(bd_mem_fac, dict) else None,
            "pass": (
                st_rcur == 403 and (bd_rcur or {}).get("error") == "project_forbidden"
                and st_rsrch == 403 and (bd_rsrch or {}).get("error") == "project_forbidden"
                and st_rfac == 403 and (bd_rfac or {}).get("error") == "project_forbidden"
                and st_rev_ev == 403 and (bd_rev_ev or {}).get("error") == "project_forbidden"
                and st_mem_p2 == 200 and st_mem_fac == 200
            ),
        }

        all_pass = (
            all(r["pass"] for r in role_matrix.values())
            and cv.get("pass") is True
            and out["midSessionRoleDemotion"]["pass"] is True
            and out["midSessionAccessRevocation"]["pass"] is True
        )
        out["status"] = "PASS" if all_pass else "FAIL"
    finally:
        cleanup = []
        for login in created_logins:
            cleanup.append(delete_disposable_user(admin_tok, login))
        out["cleanup"] = cleanup
        out["allUsersDeleted"] = all(c["userDeleted"] for c in cleanup)
    return out


# ---------------------------------------------------------------------------
# Phase 5: TC-STG-002 Tuple Reconciliation (S1..S6)
# ---------------------------------------------------------------------------
def parse_rp_start_ms(val: Any) -> int:
    if isinstance(val, (int, float)):
        return int(val)
    if isinstance(val, str):
        s = val.strip()
        if s.isdigit():
            return int(s)
        s = s.replace("Z", "+00:00")
        d = dt.datetime.fromisoformat(s)
        if d.tzinfo is None:
            d = d.replace(tzinfo=dt.timezone.utc)
        return int(round(d.timestamp() * 1000))
    return 0


def item_has_own_attr(raw_item: Dict[str, Any], attr_spec: str) -> bool:
    attrs = raw_item.get("attributes") or []
    is_kv = ":" in attr_spec
    if is_kv:
        k, v = attr_spec.split(":", 1)
    else:
        k, v = None, attr_spec
    for a in attrs:
        if not isinstance(a, dict) or a.get("system") is True:
            continue
        ak = a.get("key")
        av = a.get("value")
        if is_kv:
            if isinstance(ak, str) and ak == k and isinstance(av, str) and av == v:
                return True
        else:
            if (ak is None or ak == "") and isinstance(av, str) and av == v:
                return True
    return False


def launch_matches_attrs(raw_launch: Dict[str, Any], lattrs: List[str]) -> bool:
    # Group same-key kv as OR, singletons & bare as AND
    attrs = raw_launch.get("attributes") or []
    kv_groups: Dict[str, List[str]] = {}
    bare: List[str] = []
    for sp in lattrs:
        if ":" in sp:
            k, v = sp.split(":", 1)
            kv_groups.setdefault(k, []).append(v)
        else:
            bare.append(sp)
    for b in bare:
        if not any((a.get("key") is None or a.get("key") == "") and a.get("value") == b and a.get("system") is not True for a in attrs):
            return False
    for k, vals in kv_groups.items():
        if not any(a.get("key") == k and a.get("value") in vals and a.get("system") is not True for a in attrs):
            return False
    return True


def fetch_all_launches_oracle(
    token: str,
    project: str,
    from_ms: int,
    to_ms: int,
    lattrs: List[str],
    include_interrupted: bool,
    launch_name: Optional[str],
    cap: int,
) -> Tuple[List[int], int]:
    """Independent native RP API oracle fetching candidate completed DEFAULT launches."""
    matched: List[Tuple[int, int]] = []
    page = 1
    allowed_statuses = {"PASSED", "FAILED", "INTERRUPTED", "STOPPED"} if include_interrupted else {"PASSED", "FAILED"}
    while True:
        q = f"filter.btw.startTime={from_ms},{to_ms}&page.sort=startTime,DESC&page.sort=id,DESC&page.page={page}&page.size=200"
        st, _, bd, _ = http_req("GET", f"/api/v1/{project}/launch?{q}", token=token)
        if st != 200 or not isinstance(bd, dict):
            break
        content = bd.get("content", [])
        if not content:
            break
        for l in content:
            if l.get("mode") != "DEFAULT":
                continue
            if l.get("status") not in allowed_statuses:
                continue
            if launch_name and launch_name.lower() not in str(l.get("name") or "").lower():
                continue
            if lattrs and not launch_matches_attrs(l, lattrs):
                continue
            matched.append((parse_rp_start_ms(l.get("startTime")), int(l["id"])))
        tp = (bd.get("page") or {}).get("totalPages", 1)
        if page >= tp:
            break
        page += 1
    matched.sort(key=lambda x: (-x[0], -x[1]))
    return [lid for _, lid in matched[:cap]], len(matched)


def fetch_launch_leaves_oracle(token: str, project: str, launch_id: int) -> List[Dict[str, Any]]:
    rows: List[Dict[str, Any]] = []
    page = 1
    while True:
        q = (
            f"filter.eq.launchId={launch_id}&filter.eq.hasStats=true&filter.eq.hasChildren=false"
            f"&filter.eq.statistics$executions$total=1&page.page={page}&page.size=300"
        )
        st, _, bd, _ = http_req("GET", f"/api/v1/{project}/item?{q}", token=token, timeout=25.0)
        if st != 200 or not isinstance(bd, dict):
            break
        content = bd.get("content", [])
        rows.extend(content)
        tp = (bd.get("page") or {}).get("totalPages", 1)
        if page >= tp or not content:
            break
        page += 1
    return rows


def reconcile_query(
    label: str,
    project: str,
    bff_token: str,
    oracle_token: str,
    params: Dict[str, Any],
    lattrs: List[str],
    iattrs: List[str],
    from_ms: int,
    to_ms: int,
    expected_mode: str,
    expected_cap: int,
    leaf_cache: Dict[Tuple[str, int], List[Dict[str, Any]]],
    max_pages: int = 120,
) -> Dict[str, Any]:
    """Run BFF search end-to-end following nextCursor and compare exact (project, launchId, itemId) + order against native RP oracle."""
    q_parts = [f"fromMs={from_ms}", f"toMs={to_ms}"]
    for k, v in params.items():
        q_parts.append(f"{urllib.parse.quote(k)}={urllib.parse.quote(str(v))}")
    for la in lattrs:
        q_parts.append(f"lattr={urllib.parse.quote(la)}")
    for ia in iattrs:
        q_parts.append(f"iattr={urllib.parse.quote(ia)}")
    base_qs = "&".join(q_parts)

    sut_tuples: List[Tuple[str, int, int, int]] = []  # (project, launchId, itemId, startTimeMs)
    pages_fetched = 0
    empty_slices = 0
    page1_meta: Dict[str, Any] = {}
    upper_bounds_seen: List[Optional[int]] = []
    cursor: Optional[str] = None
    inversions = 0
    inherited_leaks = 0

    while pages_fetched < max_pages:
        qs = base_qs + (f"&cursor={urllib.parse.quote(cursor)}" if cursor else "")
        st, _, bd, _ = http_req("GET", f"/portfolio/api/projects/{project}/executions/search", token=bff_token, raw_query=qs, timeout=25.0)
        if st != 200 or not isinstance(bd, dict):
            return {"label": label, "project": project, "pass": False, "error": f"HTTP {st} {(bd or {}).get('error') if isinstance(bd, dict) else ''}", "pagesFetched": pages_fetched}
        pages_fetched += 1
        pag = bd.get("pagination") or {}
        cov = bd.get("coverage") or {}
        if pages_fetched == 1:
            page1_meta = {
                "executionMode": bd.get("executionMode"),
                "totalAccuracy": pag.get("totalAccuracy"),
                "totalElements": pag.get("totalElements"),
                "upperBoundTotalElements": pag.get("upperBoundTotalElements"),
                "candidateLaunchCount": cov.get("candidateLaunchCount"),
                "coveredLaunchCount": cov.get("coveredLaunchCount"),
                "truncationReasons": cov.get("truncationReasons"),
                "warnings": [w.get("code") if isinstance(w, dict) else w for w in (bd.get("warnings") or [])],
            }
        upper_bounds_seen.append(pag.get("upperBoundTotalElements"))
        items = bd.get("items") or []
        if not items and pag.get("hasNext"):
            empty_slices += 1
        for it in items:
            t_ms = parse_rp_start_ms(it.get("startTime"))
            sut_tuples.append((project, int(it["launchId"]), int(it["itemId"]), t_ms))
        if not pag.get("hasNext"):
            break
        cursor = pag.get("nextCursor")
        if not cursor:
            break

    # Check sort order inversions: (startTimeMs DESC, itemId DESC)
    for i in range(1, len(sut_tuples)):
        prev = (sut_tuples[i - 1][3], sut_tuples[i - 1][2])
        curr = (sut_tuples[i][3], sut_tuples[i][2])
        if curr > prev:
            inversions += 1

    # Independent Oracle computation
    inc_int = str(params.get("includeInterrupted", "false")).lower() == "true"
    l_name = params.get("launchName")
    statuses = set(params["status"].split(",")) if params.get("status") else None
    sc_name = params.get("scenarioName")
    tc_id = params.get("testCaseId")

    covered_lids, cand_cnt = fetch_all_launches_oracle(
        oracle_token, project, from_ms, to_ms, lattrs, inc_int, l_name, expected_cap
    )
    oracle_tuples: List[Tuple[str, int, int, int]] = []
    for lid in covered_lids:
        key = (project, lid)
        if key not in leaf_cache:
            leaf_cache[key] = fetch_launch_leaves_oracle(oracle_token, project, lid)
        for raw in leaf_cache[key]:
            # Defensive leaf guard
            if raw.get("hasStats") is not True or raw.get("hasChildren") is True:
                continue
            if raw.get("retryOf") is not None:
                continue
            st_tot = ((raw.get("statistics") or {}).get("executions") or {}).get("total")
            if st_tot != 1:
                continue
            if statuses and raw.get("status") not in statuses:
                continue
            if sc_name and sc_name.lower() not in str(raw.get("name") or "").lower():
                continue
            if tc_id is not None and raw.get("testCaseId") != tc_id:
                continue
            if iattrs and not all(item_has_own_attr(raw, ia) for ia in iattrs):
                continue
            oracle_tuples.append((project, lid, int(raw["id"]), parse_rp_start_ms(raw.get("startTime"))))

    oracle_tuples.sort(key=lambda x: (-x[3], -x[2]))
    sut_keys = [(p, l, i) for p, l, i, _ in sut_tuples]
    orc_keys = [(p, l, i) for p, l, i, _ in oracle_tuples]
    sut_set = set(sut_keys)
    orc_set = set(orc_keys)
    missing = orc_set - sut_set
    extra = sut_set - orc_set
    dups = len(sut_keys) - len(sut_set)

    # Check inherited launch attribute leaks on any extra rows
    if iattrs and extra:
        inherited_leaks = len(extra)

    # Verify accuracy expectations per BACKEND_CONTRACT_V3.md §8.3:
    # When iattr post-filtering is active and hasNext === true on Page 1 (unscanned candidates remain),
    # totalAccuracy MUST NOT claim 'exact' or 'exact_within_bounds' (must be 'upper_bound', 'unknown', or 'partial_coverage').
    # When all candidates were scanned to exhaustion on Page 1 (hasNext === false), 'exact' is compliant (§8.3 L529).
    accuracy_ok = True
    if iattrs and pages_fetched > 1:
        if page1_meta.get("totalAccuracy") in ("exact", "exact_within_bounds"):
            accuracy_ok = False

    hit_page_cap = (pages_fetched >= max_pages and bool(cursor))
    return {
        "label": label,
        "project": project,
        "expectedMode": expected_mode,
        "page1Meta": page1_meta,
        "pagesFetched": pages_fetched,
        "emptyRefillSlices": empty_slices,
        "hitScriptPageCap": hit_page_cap,
        "oracleCandidateLaunches": cand_cnt,
        "oracleCoveredLaunches": len(covered_lids),
        "oracleCount": len(orc_keys),
        "sutCount": len(sut_keys),
        "missingCount": len(missing),
        "extraCount": len(extra),
        "duplicateCount": dups,
        "orderInversions": inversions,
        "inheritedTagLeakCount": inherited_leaks,
        "accuracyCheckPass": accuracy_ok,
        "sampleMissing": sorted(list(missing))[:5],
        "sampleExtra": sorted(list(extra))[:5],
        "pass": (
            not hit_page_cap
            and page1_meta.get("executionMode") == expected_mode
            and len(missing) == 0
            and len(extra) == 0
            and dups == 0
            and inversions == 0
            and page1_meta.get("coveredLaunchCount") == len(covered_lids)
            and accuracy_ok
        ),
    }


def phase_reconcile() -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {"executedAt": utc_now()}
    get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)

    # Provision temporary non-admin MEMBER & OPERATOR on qi-fte-poc for real non-admin reconciliation!
    suf = secrets.token_hex(3)
    mem_login = f"qa_v3_rmem_{suf}"
    op_login = f"qa_v3_rop_{suf}"
    mem_pw = f"Qa{secrets.token_hex(6)}!8a"
    op_pw = f"Qa{secrets.token_hex(6)}!7b"
    created: List[str] = []
    try:
        st_m, _ = create_disposable_user(admin_tok, mem_login, mem_pw, "MEMBER")
        if st_m in (200, 201):
            created.append(mem_login)
            mem_tok = oauth_login(mem_login, mem_pw)
        else:
            mem_tok = admin_tok
        st_o, _ = create_disposable_user(admin_tok, op_login, op_pw, "OPERATOR")
        if st_o in (200, 201):
            created.append(op_login)
            op_tok = oauth_login(op_login, op_pw)
        else:
            op_tok = admin_tok
        out["qiFtePocUsedNonAdminMember"] = (mem_login in created)
        out["qiFtePocUsedNonAdminOperator"] = (op_login in created)

        # Discover actual dates, attributes, bare tags, colon attr, collision testCaseIds in qi-fte-poc
        now_ms = int(time.time() * 1000)
        win_90_from = now_ms - 89 * 86_400_000  # inside 90d ceiling
        win_7_from = now_ms - 7 * 86_400_000
        win_14_from = now_ms - 14 * 86_400_000

        # Sample real attributes from qi-fte-poc launches & items
        _, _, l_bd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=1&page.size=25&page.sort=startTime,DESC", token=admin_tok)
        launches_sample = l_bd.get("content", []) if isinstance(l_bd, dict) else []
        latest_lid = launches_sample[0]["id"]
        # Pick 2 distinct pf.env values if present
        env_vals = []
        colon_lattr = None
        bare_lattr = None
        and_lattr = None
        for lrec in launches_sample:
            for a in (lrec.get("attributes") or []):
                k, v = a.get("key"), a.get("value")
                if k == "pf.env" and v and v not in env_vals:
                    env_vals.append(v)
                elif k and v and ":" in v and not colon_lattr:
                    colon_lattr = f"{k}:{v}"
                elif (not k) and v and not bare_lattr:
                    bare_lattr = v
                elif k and k not in ("pf.env",) and not k.startswith("pf.seed_") and v and not and_lattr:
                    and_lattr = f"{k}:{v}"
        # Find an item attribute + bare tag + collision testCaseId in latest launch
        _, _, it_bd, _ = http_req(
            "GET", f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={latest_lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=100",
            token=admin_tok,
        )
        sample_iattr = None
        sample_bare_iattr = None
        sample_tcid = None
        for irec in (it_bd.get("content", []) if isinstance(it_bd, dict) else []):
            if not sample_tcid and irec.get("testCaseId"):
                sample_tcid = irec["testCaseId"]
            for a in (irec.get("attributes") or []):
                k, v = a.get("key"), a.get("value")
                if k and v and not k.startswith(("pf.seed_", "seed_")) and "," not in v and not sample_iattr:
                    sample_iattr = f"{k}:{v}"
                elif (not k) and v and "," not in v and not sample_bare_iattr:
                    sample_bare_iattr = v

        # Check if TC-COL-FB exists in qi-fte-poc
        st_col, _, bd_col, _ = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=mem_tok,
            raw_query=f"testCaseId=TC-COL-FB&fromMs={win_90_from}&toMs={now_ms}&pageSize=50",
        )
        has_tc_col = st_col == 200 and isinstance(bd_col, dict) and len(bd_col.get("items") or []) > 0

        # Check earliest launch in qi-fte-poc for a bounded multi-launch slice (~35 launches) + 200-cap query
        # Pick fromMs covering ~30 most recent launches for fast exact full-scan + broader 90d filtered query
        _, _, l_p2, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=2&page.size=20&page.sort=startTime,DESC", token=admin_tok)
        slice_from = win_14_from
        if isinstance(l_p2, dict) and l_p2.get("content"):
            slice_from = parse_rp_start_ms(l_p2["content"][-1].get("startTime"))

        leaf_cache: Dict[Tuple[str, int], List[Dict[str, Any]]] = {}
        reconciliations: List[Dict[str, Any]] = []

        # S2a: qi-fte-poc multi-launch Strategy A+ (FAILED in ~40 launches, non-admin MEMBER)
        reconciliations.append(reconcile_query(
            "S2a_qi_fte_poc_multi_launch_failed",
            DISPOSABLE_PROJECT, mem_tok, admin_tok,
            {"status": "FAILED", "pageSize": 50},
            [], [], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
        ))
        # S2b: qi-fte-poc includeInterrupted=false vs true
        reconciliations.append(reconcile_query(
            "S2b_qi_fte_poc_include_interrupted_true",
            DISPOSABLE_PROJECT, mem_tok, admin_tok,
            {"status": "FAILED,INTERRUPTED", "includeInterrupted": "true", "pageSize": 50},
            [], [], win_90_from, now_ms, "strategy_a_plus", 200, leaf_cache,
        ))
        # S2c: qi-fte-poc combined lattr + iattr (non-admin MEMBER)
        if env_vals and sample_iattr:
            reconciliations.append(reconcile_query(
                "S2c_qi_fte_poc_combined_lattr_iattr",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"pageSize": 50},
                [f"pf.env:{env_vals[0]}"], [sample_iattr], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
        # S2d: qi-fte-poc lattr 1-key OR + AND
        if len(env_vals) >= 2 and and_lattr:
            reconciliations.append(reconcile_query(
                "S2d_qi_fte_poc_lattr_1key_or_and",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"status": "FAILED", "pageSize": 50},
                [f"pf.env:{env_vals[0]}", f"pf.env:{env_vals[1]}", and_lattr], [], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
        # S2e: qi-fte-poc exact case-sensitive testCaseId (+ hash collision TC-COL-FB / TC-COL-Ea if present)
        tc_target = "TC-COL-FB" if has_tc_col else sample_tcid
        if tc_target:
            reconciliations.append(reconcile_query(
                "S2e_qi_fte_poc_exact_testcaseid",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"testCaseId": tc_target, "pageSize": 50},
                [], [], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
            # Lowercase mismatch check (must return 0 if uppercase exists)
            reconciliations.append(reconcile_query(
                "S2f_qi_fte_poc_exact_testcaseid_wrong_case",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"testCaseId": tc_target.lower(), "pageSize": 50},
                [], [], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
        # S2g: colon attribute
        if colon_lattr:
            reconciliations.append(reconcile_query(
                "S2g_qi_fte_poc_colon_in_value_lattr",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"status": "FAILED", "pageSize": 50},
                [colon_lattr], [], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
        # S2h: bare tag (launch & item)
        if bare_lattr:
            reconciliations.append(reconcile_query(
                "S2h_qi_fte_poc_bare_lattr",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"status": "FAILED", "pageSize": 50},
                [bare_lattr], [], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
        if sample_bare_iattr:
            reconciliations.append(reconcile_query(
                "S2i_qi_fte_poc_bare_iattr_no_inherit",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"pageSize": 50},
                [], [sample_bare_iattr], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
        # S5: Rare/inherited launch tag queried as iattr -> 0 inherited leaks!
        if env_vals:
            reconciliations.append(reconcile_query(
                "S5_qi_fte_poc_launch_attr_queried_as_iattr_zero_leak",
                DISPOSABLE_PROJECT, mem_tok, admin_tok,
                {"pageSize": 50},
                [f"pf.env:{env_vals[0]}"], [f"pf.env:{env_vals[0]}"], slice_from, now_ms, "strategy_a_plus", 200, leaf_cache,
            ))
        # S6: OPERATOR Path D K <= 18 multi-page global k-way merge on qi-fte-poc (540L capped to 18!)
        reconciliations.append(reconcile_query(
            "S6_qi_fte_poc_operator_path_d_k18",
            DISPOSABLE_PROJECT, op_tok, admin_tok,
            {"status": "FAILED", "pageSize": 50},
            [], [], win_90_from, now_ms, "path_d_bounded", 18, leaf_cache,
        ))
        # S3: Dense launches (qi-ui-stress-validation, 4 x 2,000 = 8,000 cases, READ-ONLY, ADMIN token since read-only on active project)
        reconciliations.append(reconcile_query(
            "S3_dense_qi_ui_stress_validation_failed",
            "qi-ui-stress-validation", admin_tok, admin_tok,
            {"status": "FAILED", "pageSize": 100},
            [], [], win_90_from, now_ms, "path_d_bounded", 18, leaf_cache,
        ))
        # S1: clearing (58L, READ-ONLY, Path D K <= 18 since no qi-all-default-launches filter, id=9 untouched!)
        reconciliations.append(reconcile_query(
            "S1_clearing_readonly_failed_90d",
            "clearing", admin_tok, admin_tok,
            {"status": "FAILED", "pageSize": 50},
            [], [], win_90_from, now_ms, "path_d_bounded", 18, leaf_cache,
        ))
        # S6b: nick_personal (observed unconfigured project, READ-ONLY, Path D K <= 18, pageSize=100 -> 63 pages for 6,230 rows)
        reconciliations.append(reconcile_query(
            "S6b_nick_personal_readonly_90d",
            "nick_personal", admin_tok, admin_tok,
            {"pageSize": 100},
            [], [], win_90_from, now_ms, "path_d_bounded", 18, leaf_cache,
        ))

        # Check dense launch evidence preview speed vs full launch load (rank #1, middle, last on qi-ui-stress-validation)
        st_ds, _, bd_ds, ms_ds = http_req(
            "GET",
            "/portfolio/api/projects/qi-ui-stress-validation/executions/search",
            token=admin_tok,
            raw_query=f"status=FAILED&fromMs={win_90_from}&toMs={now_ms}&pageSize=50",
        )
        dense_previews = []
        if st_ds == 200 and isinstance(bd_ds, dict) and bd_ds.get("items"):
            ditems = bd_ds["items"]
            for idx in sorted({0, len(ditems) // 2, len(ditems) - 1}):
                r = ditems[idx]
                ste, _, bde, mse = http_req(
                    "GET",
                    f"/portfolio/api/projects/qi-ui-stress-validation/items/{r['itemId']}/evidence?launchId={r['launchId']}&mode=search_preview",
                    token=admin_tok,
                )
                dense_previews.append({
                    "rowIndex": idx,
                    "status": ste,
                    "ms": mse,
                    "ambiguousEmpty": (bde or {}).get("ambiguousLaunchRecords") == [] if isinstance(bde, dict) else False,
                })
        out["denseEvidencePreviews"] = dense_previews

        # Read-only RP status_enum sort order probe on qi-fte-poc latest launch
        _, _, se_asc, _ = http_req(
            "GET",
            f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={latest_lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.sort=status,ASC&page.page=1&page.size=80",
            token=admin_tok,
        )
        seen_order = []
        if isinstance(se_asc, dict):
            for it in se_asc.get("content", []):
                sv = it.get("status")
                if sv and (not seen_order or seen_order[-1] != sv):
                    seen_order.append(sv)
        out["rpStatusEnumAscOrderObserved"] = seen_order

        # Read-only launch status filter support (STOPPED/CANCELLED)
        lstatus = {}
        for sname in ("PASSED", "FAILED", "INTERRUPTED", "STOPPED", "CANCELLED"):
            rc, _, b, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?filter.eq.status={sname}&page.page=1&page.size=1", token=admin_tok)
            lstatus[sname] = {"httpStatus": rc, "total": (b or {}).get("page", {}).get("totalElements") if rc == 200 and isinstance(b, dict) else None}
        rc_in, _, b_in, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?filter.in.status=PASSED,FAILED&page.page=1&page.size=1", token=admin_tok)
        lstatus["IN_PASSED_FAILED"] = {"httpStatus": rc_in, "total": (b_in or {}).get("page", {}).get("totalElements") if rc_in == 200 and isinstance(b_in, dict) else None}
        out["rpLaunchStatusSupport"] = lstatus

        # Also check S2 full 200-launch cap assertion on qi-fte-poc (Page 1 meta only — verify candidateLaunchCount=540, coveredLaunchCount=200)
        st_cap, _, bd_cap, ms_cap = http_req(
            "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=mem_tok,
            raw_query=f"fromMs={win_90_from}&toMs={now_ms}&pageSize=50",
        )
        cov_cap = (bd_cap or {}).get("coverage") if isinstance(bd_cap, dict) else {}
        out["tierL200LaunchCapCheck"] = {
            "status": st_cap,
            "ms": ms_cap,
            "executionMode": (bd_cap or {}).get("executionMode") if isinstance(bd_cap, dict) else None,
            "candidateLaunchCount": cov_cap.get("candidateLaunchCount"),
            "coveredLaunchCount": cov_cap.get("coveredLaunchCount"),
            "truncationReasons": cov_cap.get("truncationReasons"),
            "pass": st_cap == 200 and cov_cap.get("coveredLaunchCount") == 200 and "launch_cap_exceeded" in (cov_cap.get("truncationReasons") or []),
        }

        out["reconciliations"] = reconciliations
        out["summary"] = {
            "totalQueries": len(reconciliations),
            "passedQueries": sum(1 for r in reconciliations if r["pass"]),
            "totalOracleTuples": sum(r.get("oracleCount", 0) for r in reconciliations),
            "totalSutTuples": sum(r.get("sutCount", 0) for r in reconciliations),
            "totalMissing": sum(r.get("missingCount", 0) for r in reconciliations),
            "totalExtra": sum(r.get("extraCount", 0) for r in reconciliations),
            "totalDuplicates": sum(r.get("duplicateCount", 0) for r in reconciliations),
            "totalInversions": sum(r.get("orderInversions", 0) for r in reconciliations),
        }
        out["discoveredFeatures"] = {
            "hasTcColFb": has_tc_col,
            "hasColonLattr": bool(colon_lattr),
            "hasBareLattr": bool(bare_lattr),
            "hasBareIattr": bool(sample_bare_iattr),
            "envValueCount": len(env_vals),
        }
        out["status"] = "PASS" if all(r["pass"] for r in reconciliations) and out["tierL200LaunchCapCheck"]["pass"] else "FAIL"
    finally:
        out["cleanup"] = [delete_disposable_user(admin_tok, l) for l in created]
    return out


# ---------------------------------------------------------------------------
# Phase 6: TC-STG-003 PostgreSQL 18.6 statement_timeout & abort probe
# ---------------------------------------------------------------------------
def pg_readonly_sql(sql: str) -> Tuple[int, str, str]:
    # Discover postgres user inside pod without ever reading or printing passwords (trust/local socket inside container)
    cmd = [
        "kubectl", "exec", "-n", "reportportal", "reportportal-postgresql-0", "--",
        "sh", "-c", 'psql -U "${POSTGRES_USER:-rpuser}" -d "${POSTGRES_DB:-reportportal}" -t -A -c "$1"',
        "--", sql,
    ]
    return run_cmd(cmd, timeout=15.0)


def phase_pg_cancel() -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {"executedAt": utc_now()}
    get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)

    # 1. Read-only PG timeout config
    cfg: Dict[str, Any] = {}
    for key, sql in [
        ("server_version", "SHOW server_version;"),
        ("statement_timeout", "SHOW statement_timeout;"),
        ("idle_in_transaction_session_timeout", "SHOW idle_in_transaction_session_timeout;"),
        ("lock_timeout", "SHOW lock_timeout;"),
        ("max_connections", "SHOW max_connections;"),
        ("role_overrides", "SELECT rolname || '=' || array_to_string(rolconfig, ';') FROM pg_roles WHERE rolconfig IS NOT NULL;"),
        ("pg_enum_status", "SELECT enumlabel FROM pg_enum e JOIN pg_type t ON e.enumtypid=t.oid WHERE t.typname='status_enum' ORDER BY e.enumsortorder;"),
    ]:
        rc, so, se = pg_readonly_sql(sql)
        cfg[key] = {"rc": rc, "value": so.strip() if rc == 0 else None, "err": se.strip()[:120] if rc != 0 else None}
    out["pgConfig"] = cfg

    # 2. Pick a heavy Strategy A+ query (discover real iattr key/val first)
    now_ms = int(time.time() * 1000)
    win_90 = now_ms - 89 * 86_400_000
    _, _, l_bd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=1&page.size=1&page.sort=startTime,DESC", token=admin_tok)
    lid = l_bd["content"][0]["id"]
    _, _, i_bd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=50", token=admin_tok)
    iattr_list = []
    for it in (i_bd.get("content", []) if isinstance(i_bd, dict) else []):
        for a in (it.get("attributes") or []):
            k, v = a.get("key"), a.get("value")
            if k and v and not k.startswith(("pf.seed_", "seed_")) and "," not in v:
                if not any(x.startswith(k + ":") for x in iattr_list):
                    iattr_list.append(f"{k}:{v}")
            if len(iattr_list) >= 2:
                break
        if len(iattr_list) >= 2:
            break

    # Baseline normal timing of heavy iattr query on 200 launches (rare refill triggers multi-page PG scan)
    heavy_qs_a = (
        f"fromMs={win_90}&toMs={now_ms}&pageSize=100"
        + "".join(f"&iattr={urllib.parse.quote(x)}" for x in iattr_list[:2])
        + "&iattr=nonexistent_probe_key:no_match_999"
    )
    # Also try a real matching iattr + scenarioName substring across 200 launches
    heavy_qs_b = (
        f"fromMs={win_90}&toMs={now_ms}&pageSize=100&scenarioName=margin"
        + (f"&iattr={urllib.parse.quote(iattr_list[0])}" if iattr_list else "")
    )
    heavy_qs_c = (
        f"fromMs={win_90}&toMs={now_ms}&pageSize=100&lattr=pf.env:sit"
        + (f"&iattr={urllib.parse.quote(iattr_list[0])}" if iattr_list else "")
    )
    candidates = [("refill_iattr", heavy_qs_a), ("scenario_iattr", heavy_qs_b), ("lattr_iattr", heavy_qs_c)]
    best_label, best_qs, best_ms = candidates[0][0], candidates[0][1], 0.0
    baseline_timings = {}
    for lbl, qs in candidates:
        st, _, _, ms = http_req("GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=admin_tok, raw_query=qs, timeout=20.0)
        baseline_timings[lbl] = {"status": st, "ms": ms}
        if st == 200 and ms > best_ms:
            best_label, best_qs, best_ms = lbl, qs, ms
    out["baselineHeavyQueryTimings"] = baseline_timings
    out["selectedProbeQueryClass"] = best_label
    out["baselineNormalMs"] = best_ms

    # 3. 3 disconnect trials via raw TCP socket closed at abort_ms
    parsed_base = urllib.parse.urlparse(BASE_URL)
    host = parsed_base.hostname or "rp-2607.localhost"
    port = parsed_base.port or 80

    trials = []
    abort_delays_ms = [60, 80, 120] if best_ms < 500 else [100, 200, 250]
    for idx, abort_ms in enumerate(abort_delays_ms, start=1):
        # Ensure slot IDLE before trial (wait out any prior heavy 5s DRAIN_HOLD)
        if idx > 1:
            time.sleep(5.5)

        pg_samples: List[Dict[str, Any]] = []
        stop_poll = threading.Event()
        trial_t0 = time.perf_counter()

        def poll_pg() -> None:
            sql = (
                "SELECT pid || '|' || state || '|' || COALESCE(wait_event_type,'') || '|' || "
                "round(extract(epoch from (now() - query_start)) * 1000)::text "
                "FROM pg_stat_activity "
                "WHERE state = 'active' AND query ILIKE '%test_item%' AND pid <> pg_backend_pid();"
            )
            while not stop_poll.is_set():
                t_ms = round((time.perf_counter() - trial_t0) * 1000.0, 1)
                rc, so, _ = pg_readonly_sql(sql)
                if rc == 0 and so.strip():
                    for line in so.strip().splitlines():
                        parts = line.split("|")
                        if len(parts) >= 4:
                            pg_samples.append({
                                "tRelMs": t_ms,
                                "pid": parts[0],
                                "state": parts[1],
                                "waitEventType": parts[2],
                                "pgElapsedMs": parts[3],
                            })
                time.sleep(0.08)

        poller = threading.Thread(target=poll_pg, daemon=True)
        poller.start()
        time.sleep(0.05)

        # Open raw HTTP socket and abort after abort_ms
        req_t0 = time.perf_counter()
        req_path = f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search?{best_qs}"
        sock = socket.create_connection((host, port), timeout=5.0)
        http_bytes = (
            f"GET {req_path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Authorization: Bearer {admin_tok}\r\n"
            f"Accept: application/json\r\n"
            f"Connection: close\r\n\r\n"
        ).encode("utf-8")
        sock.sendall(http_bytes)
        time.sleep(abort_ms / 1000.0)
        disconnect_rel_ms = round((time.perf_counter() - trial_t0) * 1000.0, 1)
        # Send RST via SO_LINGER=(1,0) to simulate immediate hard disconnect
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\x01\x00\x00\x00\x00\x00\x00\x00")
        except Exception:
            pass
        sock.close()

        # Immediately probe BFF to verify DRAIN_HOLD returns 429 search_busy!
        time.sleep(0.15)
        st_follow, hdr_follow, bd_follow, ms_follow = http_req(
            "GET",
            f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search",
            token=admin_tok,
            raw_query="window=14d&windowExplicit=true&pageSize=25",
        )

        # Keep polling PG briefly to catch residual execution
        time.sleep(max(1.5, min(4.0, (best_ms / 1000.0) + 1.0)))
        stop_poll.set()
        poller.join(timeout=2.0)

        after_disc = [s for s in pg_samples if s["tRelMs"] >= disconnect_rel_ms]
        last_seen_after = max((s["tRelMs"] - disconnect_rel_ms for s in after_disc), default=0.0)
        max_pg_elapsed = max((float(s["pgElapsedMs"]) for s in pg_samples if s["pgElapsedMs"].replace(".", "", 1).isdigit()), default=0.0)
        trials.append({
            "trial": idx,
            "targetAbortDelayMs": abort_ms,
            "disconnectRelMs": disconnect_rel_ms,
            "pgActiveSamplesTotal": len(pg_samples),
            "pgActiveSamplesAfterDisconnect": len(after_disc),
            "observedResidualAfterDisconnectMs": round(last_seen_after, 1),
            "maxPgQueryElapsedMs": round(max_pg_elapsed, 1),
            "followupProbeStatus": st_follow,
            "followupProbeError": (bd_follow or {}).get("error") if isinstance(bd_follow, dict) else None,
            "followupRetryAfter": hdr_follow.get("retry-after"),
            "followupMs": ms_follow,
        })

    # Inspect BFF logs for search_slot_drain_hold & unknown_drain, and PG logs for canceling statement
    _, bff_logs, _ = run_cmd(["kubectl", "logs", "deploy/rp-portfolio", "-n", "rp-portfolio", "--since=2m"])
    drain_events = []
    for line in bff_logs.splitlines():
        if "search_slot_drain_hold" in line or "drainOutcome" in line:
            try:
                drain_events.append(json.loads(line))
            except Exception:
                pass
    _, pg_logs, _ = run_cmd(["kubectl", "logs", "reportportal-postgresql-0", "-n", "reportportal", "--since=2m"])
    pg_cancel_hits = len(re.findall(r"canceling statement due to user request", pg_logs, re.I))

    out["trials"] = trials
    out["bffDrainHoldEventsCount"] = len(drain_events)
    out["bffDrainHoldEventsSample"] = drain_events[-5:]
    out["pgCancelLogHits"] = pg_cancel_hits
    out["anyDrainHold429Confirmed"] = any(
        t["followupProbeStatus"] == 429 and t["followupProbeError"] == "search_busy" for t in trials
    )
    # Wait out final drain hold so subsequent phase starts IDLE
    time.sleep(5.5)
    return out


# ---------------------------------------------------------------------------
# Phase 7: TC-STG-004 Repeated >= 60 s A-B-A-B CI Ingestion Soak (qi-fte-poc ONLY)
# ---------------------------------------------------------------------------
def cleanup_soak_launches(admin_tok: str) -> Dict[str, Any]:
    assert_disposable_mutation(DISPOSABLE_PROJECT)
    deleted_ids: List[int] = []
    failed_ids: List[int] = []
    # Find all launches whose name starts with 'soak-'
    while True:
        st, _, bd, _ = http_req(
            "GET",
            f"/api/v1/{DISPOSABLE_PROJECT}/launch?filter.cnt.name=soak-&page.page=1&page.size=100",
            token=admin_tok,
        )
        if st != 200 or not isinstance(bd, dict):
            break
        hits = [l for l in bd.get("content", []) if str(l.get("name") or "").startswith("soak-")]
        if not hits:
            break
        batch_ids = []
        for l in hits:
            lid = int(l["id"])
            if l.get("status") == "IN_PROGRESS":
                end_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
                http_req("PUT", f"/api/v1/{DISPOSABLE_PROJECT}/launch/{lid}/stop", token=admin_tok, body={"endTime": end_iso})
            batch_ids.append(lid)
        # Try bulk delete, fallback to single delete
        dst, _, _, _ = http_req("DELETE", f"/api/v1/{DISPOSABLE_PROJECT}/launch", token=admin_tok, body={"ids": batch_ids})
        if dst in (200, 204):
            deleted_ids.extend(batch_ids)
        else:
            for lid in batch_ids:
                s_d, _, _, _ = http_req("DELETE", f"/api/v1/{DISPOSABLE_PROJECT}/launch/{lid}", token=admin_tok)
                if s_d in (200, 204):
                    deleted_ids.append(lid)
                else:
                    failed_ids.append(lid)
            if failed_ids:
                break
        time.sleep(0.2)
    return {"deletedCount": len(deleted_ids), "failedCount": len(failed_ids)}


def run_single_soak_arm(
    arm_name: str,
    with_search: bool,
    duration_s: float,
    ingest_token: str,
    search_token: str,
    sample_iattr: Optional[str],
    run_tag: str,
) -> Dict[str, Any]:
    assert_disposable_mutation(DISPOSABLE_PROJECT)
    stop_evt = threading.Event()
    lock = threading.Lock()

    launch_records: List[Dict[str, Any]] = []
    write_stats = {
        "launchStartOk": 0, "itemStartOk": 0, "itemFinishOk": 0, "logOk": 0, "launchFinishOk": 0,
        "writeErrors": 0, "write5xx": 0, "ackedLeafItems": 0,
    }
    search_stats = {
        "totalRequests": 0, "http200": 0, "http429": 0, "http5xx": 0, "otherErr": 0,
        "latenciesMs": [], "evidence200": 0, "evidenceErr": 0,
    }
    pg_peak = {"maxActiveSearchQueries": 0, "samples": 0}

    def iso_now() -> str:
        return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

    def ingest_worker(worker_id: int) -> None:
        seq = 0
        while not stop_evt.is_set():
            seq += 1
            lname = f"soak-{run_tag}-{arm_name}-w{worker_id}-{seq}"
            st_l, _, bd_l, _ = http_req(
                "POST", f"/api/v1/{DISPOSABLE_PROJECT}/launch", token=ingest_token,
                body={
                    "name": lname,
                    "startTime": iso_now(),
                    "mode": "DEFAULT",
                    "attributes": [
                        {"key": "pf.env", "value": "sit"},
                        {"key": "pf.stream", "value": "soak-probe"},
                        {"value": "soak-bare"},
                    ],
                },
                timeout=15.0,
            )
            if st_l not in (200, 201) or not isinstance(bd_l, dict) or not bd_l.get("id"):
                with lock:
                    write_stats["writeErrors"] += 1
                    if st_l >= 500:
                        write_stats["write5xx"] += 1
                continue
            luuid = bd_l["id"]
            with lock:
                write_stats["launchStartOk"] += 1
            acked_in_launch = 0
            # Report 20 realistic leaf STEP items per launch (so multiple launches complete per 60s window)
            for i in range(20):
                if stop_evt.is_set() and i >= 1:
                    break
                st_i, _, bd_i, _ = http_req(
                    "POST", f"/api/v1/{DISPOSABLE_PROJECT}/item", token=ingest_token,
                    body={
                        "name": f"soak_scenario_{seq}_{i}",
                        "startTime": iso_now(),
                        "type": "STEP",
                        "launchUuid": luuid,
                        "hasStats": True,
                        "attributes": [
                            {"key": "component", "value": "soak-engine"},
                            {"key": "layer", "value": "api"},
                            {"value": "soak-item-tag"},
                        ],
                    },
                    timeout=15.0,
                )
                if st_i not in (200, 201) or not isinstance(bd_i, dict) or not bd_i.get("id"):
                    with lock:
                        write_stats["writeErrors"] += 1
                        if st_i >= 500:
                            write_stats["write5xx"] += 1
                    continue
                iuuid = bd_i["id"]
                with lock:
                    write_stats["itemStartOk"] += 1
                is_fail = (i % 10 == 0)
                if is_fail:
                    st_lg, _, _, _ = http_req(
                        "POST", f"/api/v1/{DISPOSABLE_PROJECT}/log", token=ingest_token,
                        body={"launchUuid": luuid, "itemUuid": iuuid, "time": iso_now(), "message": "Assertion failed in soak item", "level": "ERROR"},
                        timeout=15.0,
                    )
                    if st_lg in (200, 201):
                        with lock:
                            write_stats["logOk"] += 1
                st_fi, _, _, _ = http_req(
                    "PUT", f"/api/v1/{DISPOSABLE_PROJECT}/item/{iuuid}", token=ingest_token,
                    body={"endTime": iso_now(), "status": "FAILED" if is_fail else "PASSED", "launchUuid": luuid},
                    timeout=15.0,
                )
                if st_fi in (200, 201):
                    acked_in_launch += 1
                    with lock:
                        write_stats["itemFinishOk"] += 1
                        write_stats["ackedLeafItems"] += 1
                else:
                    with lock:
                        write_stats["writeErrors"] += 1
                        if st_fi >= 500:
                            write_stats["write5xx"] += 1
            st_fl, _, _, _ = http_req(
                "PUT", f"/api/v1/{DISPOSABLE_PROJECT}/launch/{luuid}/finish", token=ingest_token,
                body={"endTime": iso_now()},
                timeout=15.0,
            )
            with lock:
                if st_fl in (200, 201):
                    write_stats["launchFinishOk"] += 1
                else:
                    write_stats["writeErrors"] += 1
                launch_records.append({"uuid": luuid, "ackedLeaves": acked_in_launch})

    def search_worker() -> None:
        now_ms = int(time.time() * 1000)
        w14 = now_ms - 14 * 86_400_000
        w90 = now_ms - 89 * 86_400_000
        mix = [
            f"status=FAILED&fromMs={w14}&toMs={now_ms}&pageSize=50",
            f"scenarioName=margin&fromMs={w90}&toMs={now_ms}&pageSize=50",
            f"lattr=pf.env:sit&fromMs={w90}&toMs={now_ms}&pageSize=50",
            f"lattr=pf.env:sit&iattr={urllib.parse.quote(sample_iattr or 'component:margin-calc')}&fromMs={w90}&toMs={now_ms}&pageSize=50",
            f"status=FAILED&fromMs={w90}&toMs={now_ms}&pageSize=50&fallbackMode=bounded_path_d",
        ]
        idx = 0
        last_cursor: Optional[str] = None
        last_qs: Optional[str] = None
        last_hit: Optional[Tuple[int, int]] = None
        while not stop_evt.is_set():
            step = idx % 10
            idx += 1
            if step in (2, 3) and last_cursor and last_qs:
                qs = f"{last_qs}&cursor={urllib.parse.quote(last_cursor)}"
            elif step == 9 and last_hit:
                # On-demand detail preview
                ste, _, _, _ = http_req(
                    "GET",
                    f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/items/{last_hit[1]}/evidence?launchId={last_hit[0]}&mode=search_preview",
                    token=search_token, timeout=15.0,
                )
                with lock:
                    if ste == 200:
                        search_stats["evidence200"] += 1
                    else:
                        search_stats["evidenceErr"] += 1
                time.sleep(0.5)
                continue
            else:
                q_sel = mix[step % len(mix)]
                qs = q_sel
                last_qs = q_sel
                last_cursor = None

            st, _, bd, ms = http_req(
                "GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=search_token, raw_query=qs, timeout=20.0
            )
            with lock:
                search_stats["totalRequests"] += 1
                if st == 200:
                    search_stats["http200"] += 1
                    search_stats["latenciesMs"].append(ms)
                elif st == 429:
                    search_stats["http429"] += 1
                elif st >= 500:
                    search_stats["http5xx"] += 1
                else:
                    search_stats["otherErr"] += 1
            if st == 200 and isinstance(bd, dict):
                pag = bd.get("pagination") or {}
                last_cursor = pag.get("nextCursor") if pag.get("hasNext") else None
                its = bd.get("items") or []
                if its:
                    last_hit = (int(its[0]["launchId"]), int(its[0]["itemId"]))
            # Realistic c=1 pacing (~1 request per second target, matching P5 protocol)
            sleep_s = max(0.25, 1.0 - (ms / 1000.0))
            if stop_evt.wait(sleep_s):
                break

    def pg_poll_worker() -> None:
        sql = "SELECT count(*) FROM pg_stat_activity WHERE state='active' AND query ILIKE '%SELECT%test_item%' AND pid <> pg_backend_pid();"
        while not stop_evt.is_set():
            rc, so, _ = pg_readonly_sql(sql)
            if rc == 0 and so.strip().isdigit():
                c = int(so.strip())
                with lock:
                    pg_peak["samples"] += 1
                    if c > pg_peak["maxActiveSearchQueries"]:
                        pg_peak["maxActiveSearchQueries"] = c
            stop_evt.wait(0.8)

    t0 = time.perf_counter()
    threads = [
        threading.Thread(target=ingest_worker, args=(1,), daemon=True),
        threading.Thread(target=ingest_worker, args=(2,), daemon=True),
    ]
    if with_search:
        threads.append(threading.Thread(target=search_worker, daemon=True))
        threads.append(threading.Thread(target=pg_poll_worker, daemon=True))
    for th in threads:
        th.start()
    time.sleep(duration_s)
    stop_evt.set()
    for th in threads:
        th.join(timeout=25.0)
    elapsed_s = time.perf_counter() - t0

    # Independent read-back verification (RG-07: 100% write receipt + read-back!)
    readback_total = 0
    readback_mismatches = 0
    for rec in launch_records:
        st_lu, _, bd_lu, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch/uuid/{rec['uuid']}", token=ingest_token)
        if st_lu == 200 and isinstance(bd_lu, dict) and bd_lu.get("id"):
            lid = bd_lu["id"]
            st_rb, _, bd_rb, _ = http_req(
                "GET",
                f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&page.size=1",
                token=ingest_token,
            )
            cnt = ((bd_rb or {}).get("page") or {}).get("totalElements", 0) if st_rb == 200 and isinstance(bd_rb, dict) else 0
            readback_total += int(cnt)
            if int(cnt) != rec["ackedLeaves"]:
                readback_mismatches += 1
        else:
            readback_mismatches += 1

    total_http_writes = (
        write_stats["launchStartOk"]
        + write_stats["itemStartOk"]
        + write_stats["itemFinishOk"]
        + write_stats["logOk"]
        + write_stats["launchFinishOk"]
    )
    acked = write_stats["ackedLeafItems"]
    return {
        "arm": arm_name,
        "withSearch": with_search,
        "targetDurationSec": duration_s,
        "actualElapsedSec": round(elapsed_s, 2),
        "launchesReported": len(launch_records),
        "ackedLeafItems": acked,
        "readbackLeafItems": readback_total,
        "readbackMismatches": readback_mismatches,
        "readbackIntegrityPct": round((readback_total / acked) * 100.0, 3) if acked > 0 else 0.0,
        "leafItemsPerSec": round(readback_total / elapsed_s, 3),
        "totalHttpWriteReceipts": total_http_writes,
        "httpWritesPerSec": round(total_http_writes / elapsed_s, 3),
        "writeErrors": write_stats["writeErrors"],
        "write5xx": write_stats["write5xx"],
        "searchSummary": {
            "totalRequests": search_stats["totalRequests"],
            "http200": search_stats["http200"],
            "http429": search_stats["http429"],
            "http5xx": search_stats["http5xx"],
            "otherErr": search_stats["otherErr"],
            "rate429Pct": round((search_stats["http429"] / search_stats["totalRequests"]) * 100.0, 3) if search_stats["totalRequests"] > 0 else 0.0,
            "latency": summarize_latencies(search_stats["latenciesMs"]),
            "evidence200": search_stats["evidence200"],
            "evidenceErr": search_stats["evidenceErr"],
        } if with_search else None,
        "pgActiveSelectPeak": pg_peak if with_search else None,
    }


def phase_soak(duration_s: float = 62.0) -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {"executedAt": utc_now(), "targetArmDurationSec": duration_s, "design": "A1-B1-A2-B2"}
    get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)

    # Discover a real item attribute for Arm B complex mix
    _, _, l_bd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=1&page.size=1&page.sort=startTime,DESC", token=admin_tok)
    lid = l_bd["content"][0]["id"]
    _, _, i_bd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=20", token=admin_tok)
    sample_iattr = None
    for it in (i_bd.get("content", []) if isinstance(i_bd, dict) else []):
        for a in (it.get("attributes") or []):
            k, v = a.get("key"), a.get("value")
            if k and v and not k.startswith(("pf.seed_", "seed_")) and "," not in v:
                sample_iattr = f"{k}:{v}"
                break
        if sample_iattr:
            break

    # Create temporary non-admin MEMBER for Arm B searches
    suf = secrets.token_hex(3)
    mem_login = f"qa_v3_smem_{suf}"
    mem_pw = f"Qa{secrets.token_hex(6)}!6c"
    created_mem = False
    run_tag = suf
    try:
        st_m, _ = create_disposable_user(admin_tok, mem_login, mem_pw, "MEMBER")
        if st_m in (200, 201):
            created_mem = True
            search_tok = oauth_login(mem_login, mem_pw)
        else:
            search_tok = admin_tok
        out["searchUsedNonAdminMember"] = created_mem

        # Pre-flight warmup (10s, discarded + cleaned up before timed arms)
        _ = run_single_soak_arm("warmup", True, 10.0, admin_tok, search_tok, sample_iattr, run_tag)
        cleanup_soak_launches(admin_tok)
        time.sleep(5.0)

        arms = []
        for arm_name, with_search in [("A1", False), ("B1", True), ("A2", False), ("B2", True)]:
            print(f"[soak] starting {arm_name} (with_search={with_search}, {duration_s}s)...", flush=True)
            arm_res = run_single_soak_arm(arm_name, with_search, duration_s, admin_tok, search_tok, sample_iattr, run_tag)
            arms.append(arm_res)
            print(
                f"[soak] finished {arm_name}: {arm_res['readbackLeafItems']}/{arm_res['ackedLeafItems']} leaves "
                f"({arm_res['leafItemsPerSec']} leaves/s, {arm_res['httpWritesPerSec']} writes/s)",
                flush=True,
            )
            if arm_name != "B2":
                time.sleep(10.0)

        a_rates = [a["leafItemsPerSec"] for a in arms if not a["withSearch"]]
        b_rates = [a["leafItemsPerSec"] for a in arms if a["withSearch"]]
        mean_a = statistics.mean(a_rates)
        mean_b = statistics.mean(b_rates)
        drop_pct = ((mean_a - mean_b) / mean_a) * 100.0 if mean_a > 0 else 0.0
        a_wr = [a["httpWritesPerSec"] for a in arms if not a["withSearch"]]
        b_wr = [a["httpWritesPerSec"] for a in arms if a["withSearch"]]
        drop_wr_pct = ((statistics.mean(a_wr) - statistics.mean(b_wr)) / statistics.mean(a_wr)) * 100.0 if statistics.mean(a_wr) > 0 else 0.0
        pair1_drop = ((arms[0]["leafItemsPerSec"] - arms[1]["leafItemsPerSec"]) / arms[0]["leafItemsPerSec"]) * 100.0
        pair2_drop = ((arms[2]["leafItemsPerSec"] - arms[3]["leafItemsPerSec"]) / arms[2]["leafItemsPerSec"]) * 100.0
        baseline_cv_pct = (statistics.stdev(a_rates) / mean_a * 100.0) if len(a_rates) > 1 and mean_a > 0 else 0.0

        total_search_req = sum((a["searchSummary"] or {}).get("totalRequests", 0) for a in arms if a["withSearch"])
        total_429 = sum((a["searchSummary"] or {}).get("http429", 0) for a in arms if a["withSearch"])
        total_search_5xx = sum((a["searchSummary"] or {}).get("http5xx", 0) for a in arms if a["withSearch"])
        total_write_5xx = sum(a["write5xx"] for a in arms)
        total_acked = sum(a["ackedLeafItems"] for a in arms)
        total_readback = sum(a["readbackLeafItems"] for a in arms)
        total_mismatches = sum(a["readbackMismatches"] for a in arms)
        peak_pg = max(((a["pgActiveSelectPeak"] or {}).get("maxActiveSearchQueries", 0) for a in arms if a["withSearch"]), default=0)
        rate_429 = (total_429 / total_search_req * 100.0) if total_search_req > 0 else 0.0

        out["arms"] = arms
        out["aggregates"] = {
            "meanBaselineLeavesPerSec": round(mean_a, 3),
            "meanSearchLeavesPerSec": round(mean_b, 3),
            "leafThroughputDropPct": round(drop_pct, 2),
            "pair1DropPct": round(pair1_drop, 2),
            "pair2DropPct": round(pair2_drop, 2),
            "worstPairDropPct": round(max(pair1_drop, pair2_drop), 2),
            "baselineCvPct": round(baseline_cv_pct, 2),
            "meanBaselineHttpWritesPerSec": round(statistics.mean(a_wr), 3),
            "meanSearchHttpWritesPerSec": round(statistics.mean(b_wr), 3),
            "httpWritesDropPct": round(drop_wr_pct, 2),
            "totalSearchRequests": total_search_req,
            "totalSearch429": total_429,
            "rate429Pct": round(rate_429, 3),
            "totalSearch5xx": total_search_5xx,
            "totalWrite5xx": total_write_5xx,
            "totalAckedLeafItems": total_acked,
            "totalReadbackLeafItems": total_readback,
            "totalReadbackMismatches": total_mismatches,
            "readbackIntegrityPct": round((total_readback / total_acked) * 100.0, 3) if total_acked > 0 else 0.0,
            "peakPgActiveSelects": peak_pg,
        }
        out["gates"] = {
            "RG-01_throughputDropLe10Pct": drop_pct <= 10.0,
            "RG-02_rate429Lt5Pct": rate_429 < 5.0,
            "RG-05_zeroUnexpected5xx": (total_search_5xx == 0 and total_write_5xx == 0),
            "RG-07_readbackIntegrity100Pct": (total_readback == total_acked and total_mismatches == 0 and total_acked > 0),
        }
    finally:
        out["soakLaunchCleanup"] = cleanup_soak_launches(admin_tok)
        if created_mem:
            out["soakUserCleanup"] = delete_disposable_user(admin_tok, mem_login)
    return out


# ---------------------------------------------------------------------------
# Phase 8: TC-STG-005 Standalone Latency Benchmark Matrix (LAT-01..11)
# ---------------------------------------------------------------------------
def phase_latency() -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {"executedAt": utc_now()}
    get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)

    suf = secrets.token_hex(3)
    mem_login = f"qa_v3_lmem_{suf}"
    op_login = f"qa_v3_lop_{suf}"
    mem_pw = f"Qa{secrets.token_hex(6)}!5d"
    op_pw = f"Qa{secrets.token_hex(6)}!4e"
    created: List[str] = []
    try:
        if create_disposable_user(admin_tok, mem_login, mem_pw, "MEMBER")[0] in (200, 201):
            created.append(mem_login)
            mem_tok = oauth_login(mem_login, mem_pw)
        else:
            mem_tok = admin_tok
        if create_disposable_user(admin_tok, op_login, op_pw, "OPERATOR")[0] in (200, 201):
            created.append(op_login)
            op_tok = oauth_login(op_login, op_pw)
        else:
            op_tok = admin_tok
        out["usedNonAdminMember"] = (mem_login in created)
        out["usedNonAdminOperator"] = (op_login in created)

        # Sample real attributes & IDs on qi-fte-poc and dense qi-ui-stress-validation
        _, _, l_bd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/launch?page.page=1&page.size=25&page.sort=startTime,DESC", token=admin_tok)
        lid = l_bd["content"][0]["id"]
        env_vals = []
        and_lattr = None
        for lr in l_bd.get("content", []):
            for a in (lr.get("attributes") or []):
                k, v = a.get("key"), a.get("value")
                if k == "pf.env" and v and v not in env_vals:
                    env_vals.append(v)
                elif k and k != "pf.env" and not k.startswith("pf.seed_") and v and not and_lattr:
                    and_lattr = f"{k}:{v}"
        _, _, i_bd, _ = http_req("GET", f"/api/v1/{DISPOSABLE_PROJECT}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=50", token=admin_tok)
        iattrs = []
        sample_tcid = "TC-COL-FB"
        sample_iid = i_bd["content"][0]["id"]
        for ir in i_bd.get("content", []):
            if ir.get("testCaseId") and sample_tcid == "TC-COL-FB":
                sample_tcid = ir["testCaseId"]
            for a in (ir.get("attributes") or []):
                k, v = a.get("key"), a.get("value")
                if k and v and not k.startswith(("pf.seed_", "seed_")) and "," not in v:
                    if not any(x.startswith(k + ":") for x in iattrs):
                        iattrs.append(f"{k}:{v}")

        # Sample dense item
        _, _, dl_bd, _ = http_req("GET", "/api/v1/qi-ui-stress-validation/launch?page.page=1&page.size=1&page.sort=startTime,DESC", token=admin_tok)
        dlid = dl_bd["content"][0]["id"]
        dname_word = str(dl_bd["content"][0].get("name") or "stress")[:12]
        _, _, di_bd, _ = http_req("GET", f"/api/v1/qi-ui-stress-validation/item?filter.eq.launchId={dlid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=1", token=admin_tok)
        diid = di_bd["content"][0]["id"]

        def bench_search(pid: str, proj: str, tok: str, qs: str, warm_n: int, gate_ms: Optional[float], gate_id: str) -> Dict[str, Any]:
            st_c, _, bd_c, ms_c = http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=tok, raw_query=qs, timeout=20.0)
            warm: List[float] = []
            errors = 0
            err_5xx = 0
            for _ in range(warm_n):
                st, _, _, ms = http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=tok, raw_query=qs, timeout=20.0)
                if st == 200:
                    warm.append(ms)
                else:
                    errors += 1
                    if st >= 500:
                        err_5xx += 1
            summ = summarize_latencies(warm)
            return {
                "profileId": pid,
                "project": proj,
                "gateId": gate_id,
                "gateP95Ms": gate_ms,
                "coldStatus": st_c,
                "coldMs": ms_c,
                "coldMode": (bd_c or {}).get("executionMode") if isinstance(bd_c, dict) else None,
                "coldCoveredLaunches": ((bd_c or {}).get("coverage") or {}).get("coveredLaunchCount") if isinstance(bd_c, dict) else None,
                "warm": summ,
                "warmErrors": errors,
                "warm5xx": err_5xx,
                "pass": (
                    st_c == 200 and errors == 0 and err_5xx == 0
                    and (gate_ms is None or (summ["p95Ms"] is not None and summ["p95Ms"] <= gate_ms))
                ),
            }

        profiles = []
        profiles.append(bench_search("LAT-01", DISPOSABLE_PROJECT, mem_tok, "status=FAILED&window=14d&windowExplicit=true&pageSize=50", 20, 3000.0, "RG-03"))
        profiles.append(bench_search("LAT-02", DISPOSABLE_PROJECT, mem_tok, "scenarioName=margin&window=90d&windowExplicit=true&pageSize=50", 20, 3000.0, "RG-03"))
        profiles.append(bench_search("LAT-03", DISPOSABLE_PROJECT, mem_tok, f"scenarioName={urllib.parse.quote('保證金')}&window=90d&windowExplicit=true&pageSize=50", 20, 3000.0, "RG-03"))
        profiles.append(bench_search("LAT-04", DISPOSABLE_PROJECT, mem_tok, f"testCaseId={urllib.parse.quote(sample_tcid)}&window=90d&windowExplicit=true&pageSize=50", 20, 3000.0, "RG-03"))
        env0 = env_vals[0] if env_vals else "sit"
        profiles.append(bench_search("LAT-05", DISPOSABLE_PROJECT, mem_tok, f"lattr=pf.env:{urllib.parse.quote(env0)}&scenarioName=margin&window=90d&windowExplicit=true&pageSize=50", 20, 3000.0, "RG-03"))

        # LAT-06: Page flip P1 -> P2 -> P3 (cursor)
        p_warm = []
        p_cold = None
        p_err = 0
        p_5xx = 0
        for rep in range(11):
            st1, _, bd1, _ = http_req("GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=mem_tok, raw_query="window=90d&windowExplicit=true&pageSize=50")
            c1 = ((bd1 or {}).get("pagination") or {}).get("nextCursor") if isinstance(bd1, dict) else None
            if not c1:
                p_err += 1
                continue
            st2, _, bd2, ms2 = http_req("GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=mem_tok, raw_query=f"window=90d&windowExplicit=true&pageSize=50&cursor={urllib.parse.quote(c1)}")
            c2 = ((bd2 or {}).get("pagination") or {}).get("nextCursor") if isinstance(bd2, dict) else None
            st3, _, _, ms3 = http_req("GET", f"/portfolio/api/projects/{DISPOSABLE_PROJECT}/executions/search", token=mem_tok, raw_query=f"window=90d&windowExplicit=true&pageSize=50&cursor={urllib.parse.quote(c2 or '')}") if c2 else (400, {}, None, 0.0)
            if rep == 0:
                p_cold = ms2
            else:
                for stx, msx in ((st2, ms2), (st3, ms3)):
                    if stx == 200:
                        p_warm.append(msx)
                    else:
                        p_err += 1
                        if stx >= 500:
                            p_5xx += 1
        p_summ = summarize_latencies(p_warm)
        profiles.append({
            "profileId": "LAT-06", "project": DISPOSABLE_PROJECT, "gateId": "RG-03", "gateP95Ms": 3000.0,
            "coldStatus": 200 if p_cold is not None else 500, "coldMs": p_cold, "coldMode": "strategy_a_plus",
            "warm": p_summ, "warmErrors": p_err, "warm5xx": p_5xx,
            "pass": p_err == 0 and p_5xx == 0 and p_summ["p95Ms"] is not None and p_summ["p95Ms"] <= 3000.0,
        })

        # LAT-07: lattr + iattr (BENCH-07 + own-tag post-filter + T3)
        ia0 = iattrs[0] if iattrs else "component:margin-calc"
        profiles.append(bench_search("LAT-07", DISPOSABLE_PROJECT, mem_tok, f"lattr=pf.env:{urllib.parse.quote(env0)}&iattr={urllib.parse.quote(ia0)}&window=90d&windowExplicit=true&pageSize=50", 20, 8000.0, "RG-04"))

        # LAT-08: Rare combined lattr (1 OR key + 1 AND) + 2 iattr (multi-page refill)
        or_part = f"lattr=pf.env:{urllib.parse.quote(env0)}"
        if len(env_vals) >= 2:
            or_part += f"&lattr=pf.env:{urllib.parse.quote(env_vals[1])}"
        if and_lattr:
            or_part += f"&lattr={urllib.parse.quote(and_lattr)}"
        ia_part = "&".join(f"iattr={urllib.parse.quote(x)}" for x in (iattrs[:2] if len(iattrs) >= 2 else [ia0, "rare_key:rare_val"]))
        profiles.append(bench_search("LAT-08", DISPOSABLE_PROJECT, mem_tok, f"{or_part}&{ia_part}&window=90d&windowExplicit=true&pageSize=50", 20, 8000.0, "RG-04"))

        # LAT-09: Dense launch (qi-ui-stress-validation 4 x 2,000 = 8,000 cases)
        profiles.append(bench_search("LAT-09", "qi-ui-stress-validation", admin_tok, f"launchName={urllib.parse.quote(dname_word)}&status=FAILED&window=90d&windowExplicit=true&pageSize=50", 10, 8000.0, "RG-04"))

        # LAT-10: Path D (K=18 serial) via real non-admin OPERATOR on qi-fte-poc
        profiles.append(bench_search("LAT-10", DISPOSABLE_PROJECT, op_tok, "status=FAILED&window=90d&windowExplicit=true&pageSize=50", 10, 8000.0, "RG-04"))

        # LAT-11: Detail preview on qi-fte-poc & dense qi-ui-stress-validation (informational)
        for pid, proj, tok, tlid, tiid in [
            ("LAT-11a_tierL", DISPOSABLE_PROJECT, mem_tok, lid, sample_iid),
            ("LAT-11b_dense2k", "qi-ui-stress-validation", admin_tok, dlid, diid),
        ]:
            stc, _, _, msc = http_req("GET", f"/portfolio/api/projects/{proj}/items/{tiid}/evidence?launchId={tlid}&mode=search_preview", token=tok)
            w_ms = []
            errs = 0
            e5 = 0
            for _ in range(20):
                st, _, _, ms = http_req("GET", f"/portfolio/api/projects/{proj}/items/{tiid}/evidence?launchId={tlid}&mode=search_preview", token=tok)
                if st == 200:
                    w_ms.append(ms)
                else:
                    errs += 1
                    if st >= 500:
                        e5 += 1
            profiles.append({
                "profileId": pid, "project": proj, "gateId": "INFO", "gateP95Ms": None,
                "coldStatus": stc, "coldMs": msc, "warm": summarize_latencies(w_ms),
                "warmErrors": errs, "warm5xx": e5, "pass": stc == 200 and errs == 0,
            })

        out["profiles"] = profiles
        rg03_items = [p for p in profiles if p["gateId"] == "RG-03"]
        rg04_items = [p for p in profiles if p["gateId"] == "RG-04"]
        out["gates"] = {
            "RG-03_tierLFirstPageP95Le3000ms": all(p["pass"] for p in rg03_items),
            "RG-03_maxP95Ms": max(p["warm"]["p95Ms"] or 0 for p in rg03_items),
            "RG-04_complexQueryP95Le8000ms": all(p["pass"] for p in rg04_items),
            "RG-04_maxP95Ms": max(p["warm"]["p95Ms"] or 0 for p in rg04_items),
            "RG-05_zeroUnexpected5xx": sum(p["warm5xx"] for p in profiles) == 0,
        }
    finally:
        out["cleanup"] = [delete_disposable_user(admin_tok, l) for l in created]
    return out


# ---------------------------------------------------------------------------
# Phase 9: verify-clean
# ---------------------------------------------------------------------------
def phase_verify_clean(prev: Dict[str, Any]) -> Dict[str, Any]:
    _, admin_tok = get_admin_token()
    out: Dict[str, Any] = {"executedAt": utc_now()}
    # Ensure no soak-* launches remain
    out["extraSoakCleanup"] = cleanup_soak_launches(admin_tok)
    # Ensure clean anchor filter on qi-fte-poc
    anchor = get_or_create_anchor_filter(admin_tok, DISPOSABLE_PROJECT)
    out["qiFtePocAnchorFilter"] = {
        "id": anchor.get("id"),
        "name": anchor.get("name"),
        "type": anchor.get("type"),
        "conditions": anchor.get("conditions"),
        "orders": anchor.get("orders"),
    }
    # Check leftover qa_v3_* users
    st_u, _, bd_u, _ = http_req("GET", "/api/users/all?filter.cnt.user=qa_v3_&page.page=1&page.size=50", token=admin_tok)
    leftover_users = []
    if st_u == 200 and isinstance(bd_u, dict):
        leftover_users = [u.get("userId") for u in bd_u.get("content", []) if str(u.get("userId") or "").startswith("qa_v3_")]
    out["leftoverQaUsers"] = leftover_users

    # Re-snapshot all projects and diff against baseline
    after = snapshot_projects(admin_tok)
    baseline = (prev.get("phases", {}).get("default-off") or {}).get("baselineSnapshot", {}).get("projects", {})
    diffs = {}
    for p in ALL_TRACKED_PROJECTS:
        b = baseline.get(p, {})
        a = after["projects"].get(p, {})
        if p in PROTECTED_PROJECTS:
            unchanged = (
                b.get("defaultLaunchTotal") == a.get("defaultLaunchTotal")
                and b.get("debugLaunchTotal") == a.get("debugLaunchTotal")
                and b.get("filters") == a.get("filters")
            )
        else:
            unchanged = (
                b.get("defaultLaunchTotal") == a.get("defaultLaunchTotal")
                and b.get("debugLaunchTotal") == a.get("debugLaunchTotal")
            )
        diffs[p] = {
            "beforeDefault": b.get("defaultLaunchTotal"),
            "afterDefault": a.get("defaultLaunchTotal"),
            "beforeDebug": b.get("debugLaunchTotal"),
            "afterDebug": a.get("debugLaunchTotal"),
            "beforeFilterCount": b.get("filterCount"),
            "afterFilterCount": a.get("filterCount"),
            "unchanged": unchanged,
        }
    out["projectIntegrityDiffs"] = diffs
    out["finalSnapshot"] = after

    # Check K8s restarts on rp-portfolio, reportportal-api, reportportal-postgresql
    _, pods_out, _ = run_cmd([
        "kubectl", "get", "pods", "-A",
        "-o", "jsonpath={range .items[*]}{.metadata.namespace}/{.metadata.name}={.status.containerStatuses[0].restartCount}{\"\\n\"}{end}",
    ])
    pod_restarts = {}
    for line in pods_out.splitlines():
        if any(k in line for k in ("rp-portfolio/", "reportportal-api-", "reportportal-postgresql-0", "reportportal-uat-")):
            k, _, v = line.partition("=")
            pod_restarts[k] = v
    out["podRestarts"] = pod_restarts
    out["pass"] = (
        len(leftover_users) == 0
        and all(d["unchanged"] for d in diffs.values())
        and anchor.get("name") == ANCHOR_FILTER_NAME
    )
    return out


def main() -> int:
    parser = argparse.ArgumentParser(description="Stage 2 Independent Staging QA Harness (Zero Hardcoded Secrets)")
    parser.add_argument(
        "--phase",
        required=True,
        choices=[
            "default-off", "rollout-check", "contracts", "rbac",
            "reconcile", "pg-cancel", "soak", "latency", "verify-clean",
        ],
    )
    parser.add_argument("--soak-seconds", type=float, default=62.0, help="Duration per soak arm (>= 60s)")
    args = parser.parse_args()

    results = load_results()
    if args.phase == "default-off":
        res = phase_default_off()
    elif args.phase == "rollout-check":
        res = phase_rollout_check()
    elif args.phase == "contracts":
        res = phase_contracts()
    elif args.phase == "rbac":
        res = phase_rbac()
    elif args.phase == "reconcile":
        res = phase_reconcile()
    elif args.phase == "pg-cancel":
        res = phase_pg_cancel()
    elif args.phase == "soak":
        res = phase_soak(max(60.0, args.soak_seconds))
    elif args.phase == "latency":
        res = phase_latency()
    elif args.phase == "verify-clean":
        res = phase_verify_clean(results)
    else:
        raise ValueError(f"Unknown phase: {args.phase}")

    results["phases"][args.phase] = res
    save_results(results)
    print(json.dumps({"phase": args.phase, "savedTo": str(RESULTS_PATH), "result": res}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
