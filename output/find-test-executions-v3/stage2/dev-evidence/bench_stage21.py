#!/usr/bin/env python3
"""
Stage 2.1 — Performance & Operational Hardening Benchmark Harness (H-01 .. H-04).

SAFETY & SECURITY INVARIANTS:
- Zero hardcoded credentials, tokens, JWTs, or Basic headers. Reads RP_USER / RP_PASS
  strictly from environment variables.
- Direct localhost HTTP ONLY (ProxyHandler({}) — bypasses any corporate/shell HTTP_PROXY).
- Never mutates active/protected projects (clearing, risk, trading, nick_personal,
  qi-ui-stress-validation, superadmin_personal, default_personal).
  All synthetic writes are strictly asserted against disposable {qi-fte-poc, qi-fte-dense-poc}.
- Output JSON (sensitivity-results.json) is strictly sanitized: zero passwords, zero tokens,
  zero Basic headers, zero raw search query values.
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
KUBECONFIG = os.environ.get("KUBECONFIG", str(Path.home() / ".kube" / "rp2607.config"))
HELM_CHART = "deploy/helm/rp-portfolio"
REV18_VALUES = "/Users/nick/.gemini/antigravity/brain/fa44b027-db25-4b58-a605-1d10b5aaeb4a/scratch/helm-rev18-values.yaml"
RESULTS_PATH = Path("output/find-test-executions-v3/stage2/dev-evidence/sensitivity-results.json")

PROTECTED_PROJECTS = frozenset({
    "clearing",
    "risk",
    "trading",
    "nick_personal",
    "qi-ui-stress-validation",
    "superadmin_personal",
    "default_personal",
})
DISPOSABLE_PROJECTS = frozenset({"qi-fte-poc", "qi-fte-dense-poc"})
TRACKED_BASE_PROJECTS = [
    "clearing",
    "risk",
    "trading",
    "nick_personal",
    "qi-ui-stress-validation",
    "qi-fte-poc",
]
ANCHOR_FILTER_NAME = "qi-all-default-launches"

# Opaque direct opener bypassing all HTTP(S) proxy env vars
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def iso_now_ms() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def assert_disposable(project: str) -> None:
    if project in PROTECTED_PROJECTS or project not in DISPOSABLE_PROJECTS:
        raise RuntimeError(f"REFUSING WRITE TO NON-DISPOSABLE PROJECT: {project!r}")


def _env_with_kube() -> Dict[str, str]:
    env = dict(os.environ)
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{env.get('PATH', '')}"
    env["KUBECONFIG"] = KUBECONFIG
    return env


def run_cmd(cmd: List[str], timeout: float = 90.0) -> Tuple[int, str, str]:
    try:
        p = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            env=_env_with_kube(),
        )
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired as e:
        return 124, str(e.stdout or ""), str(e.stderr or "timeout")


def http_req(
    method: str,
    path: str,
    token: Optional[str] = None,
    raw_query: Optional[str] = None,
    body: Any = None,
    headers: Optional[Dict[str, str]] = None,
    timeout: float = 20.0,
) -> Tuple[int, Dict[str, str], Any, float]:
    url = BASE_URL + path
    if raw_query:
        url += ("&" if "?" in url else "?") + raw_query
    hdrs: Dict[str, str] = {"Accept": "application/json"}
    if token:
        hdrs["Authorization"] = f"Bearer {token}"
    data: Optional[bytes] = None
    if body is not None:
        if isinstance(body, (bytes, bytearray)):
            data = bytes(body)
        else:
            data = json.dumps(body).encode("utf-8")
            hdrs["Content-Type"] = "application/json"
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    t0 = time.perf_counter()
    try:
        with _OPENER.open(req, timeout=timeout) as resp:
            raw = resp.read()
            ms = round((time.perf_counter() - t0) * 1000.0, 2)
            rh = {k.lower(): v for k, v in resp.headers.items()}
            if not raw:
                return resp.status, rh, None, ms
            try:
                return resp.status, rh, json.loads(raw), ms
            except Exception:
                return resp.status, rh, None, ms
    except urllib.error.HTTPError as e:
        raw = e.read()
        ms = round((time.perf_counter() - t0) * 1000.0, 2)
        rh = {k.lower(): v for k, v in e.headers.items()} if e.headers else {}
        bd = None
        if raw:
            try:
                bd = json.loads(raw)
            except Exception:
                bd = None
        return e.code, rh, bd, ms
    except Exception:
        ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return 0, {}, None, ms


def oauth_login(username: str, password: str) -> str:
    client_pair = base64.b64encode(b"ui:uiman").decode("ascii")
    form = urllib.parse.urlencode({
        "grant_type": "password",
        "username": username,
        "password": password,
    }).encode("utf-8")
    st, _, bd, _ = http_req(
        "POST",
        "/uat/sso/oauth/token",
        body=form,
        headers={
            "Authorization": f"Basic {client_pair}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        timeout=20.0,
    )
    if st != 200 or not isinstance(bd, dict) or not bd.get("access_token"):
        raise RuntimeError(f"OAuth login failed (HTTP {st})")
    return str(bd["access_token"])


def get_env_admin_token() -> Tuple[str, str]:
    user = os.environ.get("RP_USER", "").strip()
    pw = os.environ.get("RP_PASS", "")
    if not user or not pw:
        raise RuntimeError("Missing RP_USER / RP_PASS environment variables (never hardcode secrets).")
    return user, oauth_login(user, pw)


def parse_rp_start_ms(val: Any) -> int:
    if isinstance(val, (int, float)):
        return int(val)
    if isinstance(val, str):
        s = val.strip()
        if s.isdigit():
            return int(s)
        d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
        if d.tzinfo is None:
            d = d.replace(tzinfo=dt.timezone.utc)
        return int(round(d.timestamp() * 1000))
    return 0


def summarize_latencies(vals: List[float]) -> Dict[str, Any]:
    if not vals:
        return {"n": 0, "minMs": None, "p50Ms": None, "p95Ms": None, "p99Ms": None, "maxMs": None, "meanMs": None}
    s = sorted(vals)
    n = len(s)
    def pct(p: float) -> float:
        idx = min(n - 1, max(0, int(math.ceil((p / 100.0) * n)) - 1))
        return round(s[idx], 2)
    return {
        "n": n,
        "minMs": round(s[0], 2),
        "p50Ms": round(statistics.median(s), 2),
        "p95Ms": pct(95.0),
        "p99Ms": pct(99.0),
        "maxMs": round(s[-1], 2),
        "meanMs": round(statistics.mean(s), 2),
    }


def load_results() -> Dict[str, Any]:
    if RESULTS_PATH.exists():
        return json.loads(RESULTS_PATH.read_text(encoding="utf-8"))
    return {
        "schema": "qi-fte-v3-stage21-sensitivity/1.0",
        "createdAt": utc_now(),
        "updatedAt": utc_now(),
        "sanitizationNote": "Zero passwords, Bearer tokens, JWTs, Basic headers, or raw search query terms stored.",
        "cluster": {
            "context": "kind-rp2607",
            "nodeAllocatableCpu": 8,
            "nodeAllocatableMemory": "12235216Ki",
            "origApiResources": {"limits": {"cpu": "1", "memory": "2Gi"}, "requests": {"cpu": "500m", "memory": "1Gi"}},
            "origPgResources": {"limits": {"cpu": "1", "memory": "1Gi"}, "requests": {"cpu": "100m", "memory": "256Mi"}},
        },
        "partA_profiling": {},
        "partB_saturationMatrix": {},
        "partB_fixedRateMatrix": {},
        "partC_dense": {},
        "partD_cancelAndRollout": {},
        "verifyClean": {},
    }


def save_results(data: Dict[str, Any]) -> None:
    data["updatedAt"] = utc_now()
    RESULTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = RESULTS_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    tmp.replace(RESULTS_PATH)


def pg_sql(sql: str, timeout: float = 20.0) -> Tuple[int, str, str]:
    cmd = [
        "kubectl", "exec", "-n", "reportportal", "reportportal-postgresql-0", "--",
        "sh", "-c", 'psql -U "${POSTGRES_USER:-rpuser}" -d "${POSTGRES_DB:-reportportal}" -t -A -c "$1"',
        "--", sql,
    ]
    return run_cmd(cmd, timeout=timeout)


def read_cgroup_stats(ns: str, target: str) -> Dict[str, Any]:
    """Reads cgroup v2 cpu.stat, cpu.max, and memory.current inside a pod/deployment."""
    rc, so, _ = run_cmd([
        "kubectl", "exec", "-n", ns, target, "--",
        "sh", "-c",
        "echo MAX=$(cat /sys/fs/cgroup/cpu.max 2>/dev/null); "
        "echo MEM=$(cat /sys/fs/cgroup/memory.current 2>/dev/null); "
        "echo MEMMAX=$(cat /sys/fs/cgroup/memory.max 2>/dev/null); "
        "cat /sys/fs/cgroup/cpu.stat 2>/dev/null",
    ], timeout=10.0)
    if rc != 0:
        return {"ok": False}
    out: Dict[str, Any] = {"ok": True, "ts": time.perf_counter()}
    for line in so.splitlines():
        line = line.strip()
        if line.startswith("MAX="):
            parts = line[4:].split()
            if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                out["limitCores"] = round(int(parts[0]) / int(parts[1]), 3)
            else:
                out["limitCores"] = None
        elif line.startswith("MEM="):
            v = line[4:].strip()
            out["memBytes"] = int(v) if v.isdigit() else None
        elif line.startswith("MEMMAX="):
            v = line[7:].strip()
            out["memMaxBytes"] = int(v) if v.isdigit() else None
        else:
            parts = line.split()
            if len(parts) == 2 and parts[1].isdigit():
                out[parts[0]] = int(parts[1])
    return out


CGROUP_TARGETS = {
    "api": ("reportportal", "deploy/reportportal-api"),
    "pg": ("reportportal", "reportportal-postgresql-0"),
    "bff": ("rp-portfolio", "deploy/rp-portfolio"),
    "traefik": ("rp-ingress", "deploy/rp-traefik"),
    "uat": ("reportportal", "deploy/reportportal-uat"),
}


def snapshot_all_cgroups() -> Dict[str, Dict[str, Any]]:
    res: Dict[str, Dict[str, Any]] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        futs = {k: ex.submit(read_cgroup_stats, ns, tgt) for k, (ns, tgt) in CGROUP_TARGETS.items()}
        for k, f in futs.items():
            res[k] = f.result()
    return res


def diff_cgroups(before: Dict[str, Dict[str, Any]], after: Dict[str, Dict[str, Any]], fallback_sec: float) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for k in CGROUP_TARGETS:
        b = before.get(k) or {}
        a = after.get(k) or {}
        if not b.get("ok") or not a.get("ok"):
            out[k] = {"ok": False}
            continue
        wall = max(0.1, (a.get("ts", 0) - b.get("ts", 0)) or fallback_sec)
        du = max(0, a.get("usage_usec", 0) - b.get("usage_usec", 0))
        duser = max(0, a.get("user_usec", 0) - b.get("user_usec", 0))
        dsys = max(0, a.get("system_usec", 0) - b.get("system_usec", 0))
        dp = max(0, a.get("nr_periods", 0) - b.get("nr_periods", 0))
        dnt = max(0, a.get("nr_throttled", 0) - b.get("nr_throttled", 0))
        dtu = max(0, a.get("throttled_usec", 0) - b.get("throttled_usec", 0))
        cores = du / (wall * 1_000_000.0)
        lim = a.get("limitCores")
        out[k] = {
            "limitCores": lim,
            "wallSec": round(wall, 2),
            "coresUsed": round(cores, 3),
            "userCores": round(duser / (wall * 1_000_000.0), 3),
            "sysCores": round(dsys / (wall * 1_000_000.0), 3),
            "utilOfLimitPct": round((cores / lim) * 100.0, 1) if lim else None,
            "nrPeriods": dp,
            "nrThrottled": dnt,
            "throttledPeriodsPct": round((dnt / dp) * 100.0, 1) if dp > 0 else 0.0,
            "throttledSec": round(dtu / 1_000_000.0, 2),
            "memMb": round(a["memBytes"] / 1_048_576.0, 1) if a.get("memBytes") is not None else None,
            "memMaxMb": round(a["memMaxBytes"] / 1_048_576.0, 1) if a.get("memMaxBytes") is not None else None,
        }
    return out


def read_pg_db_stats() -> Optional[Dict[str, int]]:
    q = (
        "SELECT temp_files||','||temp_bytes||','||blks_hit||','||blks_read||','||"
        "xact_commit||','||tup_fetched||','||tup_inserted||','||deadlocks "
        "FROM pg_stat_database WHERE datname='reportportal';"
    )
    rc, so, _ = pg_sql(q, timeout=10.0)
    if rc != 0 or not so.strip():
        return None
    parts = so.strip().split(",")
    if len(parts) != 8:
        return None
    keys = ["tempFiles", "tempBytes", "blksHit", "blksRead", "xactCommit", "tupFetched", "tupInserted", "deadlocks"]
    return {k: int(v) for k, v in zip(keys, parts)}


def diff_pg_db_stats(b: Optional[Dict[str, int]], a: Optional[Dict[str, int]]) -> Optional[Dict[str, Any]]:
    if not b or not a:
        return None
    d = {k: max(0, a[k] - b[k]) for k in b}
    d["tempMb"] = round(d["tempBytes"] / 1_048_576.0, 2)
    return d


def create_disposable_member(admin_tok: str, project: str) -> Tuple[Optional[str], str]:
    assert_disposable(project)
    suf = secrets.token_hex(3)
    login = f"qa_s21_m_{suf}"
    pw = f"Qa{secrets.token_hex(6)}!9a"
    st, _, _, _ = http_req(
        "POST",
        "/api/users",
        token=admin_tok,
        body={
            "accountRole": "USER",
            "defaultProject": project,
            "email": f"{login}@example.invalid",
            "fullName": f"Stage21 Disposable {suf}",
            "login": login,
            "password": pw,
            "projectRole": "MEMBER",
        },
        timeout=15.0,
    )
    if st in (200, 201):
        return login, oauth_login(login, pw)
    return None, admin_tok


def delete_disposable_user(admin_tok: str, login: str) -> int:
    if not login.startswith("qa_s21_"):
        raise RuntimeError("Refusing to delete non-qa_s21 user")
    st, _, bd, _ = http_req("GET", f"/api/users/{urllib.parse.quote(login)}", token=admin_tok)
    if st == 200 and isinstance(bd, dict) and bd.get("id"):
        dst, _, _, _ = http_req("DELETE", f"/api/users/{bd['id']}", token=admin_tok)
        return dst
    return st


def cleanup_soak_launches(admin_tok: str, project: str = "qi-fte-poc") -> Dict[str, int]:
    assert_disposable(project)
    deleted = 0
    failed = 0
    while True:
        st, _, bd, _ = http_req(
            "GET",
            f"/api/v1/{project}/launch?filter.cnt.name=soak-&page.page=1&page.size=100",
            token=admin_tok,
            timeout=25.0,
        )
        if st != 200 or not isinstance(bd, dict):
            break
        hits = [l for l in (bd.get("content") or []) if str(l.get("name") or "").startswith("soak-")]
        if not hits:
            break
        ids = []
        for l in hits:
            lid = int(l["id"])
            if l.get("status") == "IN_PROGRESS":
                http_req("PUT", f"/api/v1/{project}/launch/{lid}/stop", token=admin_tok, body={"endTime": iso_now_ms()})
            ids.append(lid)
        dst, _, _, _ = http_req("DELETE", f"/api/v1/{project}/launch", token=admin_tok, body={"ids": ids}, timeout=30.0)
        if dst in (200, 204):
            deleted += len(ids)
        else:
            for lid in ids:
                sd, _, _, _ = http_req("DELETE", f"/api/v1/{project}/launch/{lid}", token=admin_tok, timeout=20.0)
                if sd in (200, 204):
                    deleted += 1
                else:
                    failed += 1
            if failed:
                break
        time.sleep(0.15)
    return {"deletedCount": deleted, "failedCount": failed}


def ensure_anchor_filter(admin_tok: str, project: str) -> Dict[str, Any]:
    assert_disposable(project)
    st, _, bd, _ = http_req(
        "GET",
        f"/api/v1/{project}/filter?filter.eq.name={ANCHOR_FILTER_NAME}&page.size=10",
        token=admin_tok,
    )
    if st == 200 and isinstance(bd, dict):
        for f in bd.get("content") or []:
            if f.get("name") == ANCHOR_FILTER_NAME:
                return f
    pst, _, pbd, _ = http_req(
        "POST",
        f"/api/v1/{project}/filter",
        token=admin_tok,
        body={
            "name": ANCHOR_FILTER_NAME,
            "type": "Launch",
            "conditions": [{"filteringField": "number", "condition": "gte", "value": "1"}],
            "orders": [
                {"sortingColumn": "startTime", "isAsc": False},
                {"sortingColumn": "number", "isAsc": False},
            ],
        },
    )
    if pst not in (200, 201):
        raise RuntimeError(f"Failed creating anchor filter on {project}: HTTP {pst}")
    st2, _, bd2, _ = http_req(
        "GET",
        f"/api/v1/{project}/filter?filter.eq.name={ANCHOR_FILTER_NAME}&page.size=10",
        token=admin_tok,
    )
    for f in (bd2 or {}).get("content") or []:
        if f.get("name") == ANCHOR_FILTER_NAME:
            return f
    raise RuntimeError(f"Anchor filter not found after creation on {project}")


def snapshot_projects(admin_tok: str, include_dense: bool = False) -> Dict[str, Any]:
    projects = list(TRACKED_BASE_PROJECTS)
    if include_dense:
        projects.append("qi-fte-dense-poc")
    out: Dict[str, Any] = {}
    for p in projects:
        sd, _, bd, _ = http_req("GET", f"/api/v1/{p}/launch?page.page=1&page.size=1", token=admin_tok)
        # Note: BUG-EXT-01 bypass (never pass filter.eq.mode=DEBUG on /launch/mode)
        sm, _, bm, _ = http_req("GET", f"/api/v1/{p}/launch/mode?page.page=1&page.size=1", token=admin_tok)
        sf, _, bf, _ = http_req("GET", f"/api/v1/{p}/filter?page.page=1&page.size=20", token=admin_tok)
        filters = []
        if sf == 200 and isinstance(bf, dict):
            for f in bf.get("content") or []:
                filters.append({
                    "id": f.get("id"),
                    "name": f.get("name"),
                    "type": f.get("type"),
                    "conditions": f.get("conditions"),
                    "orders": f.get("orders"),
                })
        out[p] = {
            "defaultStatus": sd,
            "defaultLaunchTotal": ((bd or {}).get("page") or {}).get("totalElements") if sd == 200 and isinstance(bd, dict) else None,
            "debugStatus": sm,
            "debugLaunchTotal": ((bm or {}).get("page") or {}).get("totalElements") if sm == 200 and isinstance(bm, dict) else None,
            "filterCount": len(filters),
            "filters": filters,
        }
    return {"capturedAt": utc_now(), "projects": out}


def helm_set_search(
    image_tag: str,
    enabled: bool = True,
    max_launches: int = 50,
    allowed_projects: str = "qi-fte-poc,qi-ui-stress-validation,clearing,nick_personal",
    expected_anchors: str = "qi-fte-poc",
    heavy_hold_ms: int = 8000,
    extra_sets: Optional[List[str]] = None,
) -> Tuple[int, float, str]:
    cmd = [
        "helm", "upgrade", "rp-portfolio", HELM_CHART, "-n", "rp-portfolio",
        "-f", REV18_VALUES,
        "--set", f"image.tag={image_tag}",
        "--set", f"search.enabled={'true' if enabled else 'false'}",
        "--set", f"search.maxLaunches={max_launches}",
        "--set", f"search.abortDrainHoldHeavyMs={heavy_hold_ms}",
    ]
    if enabled:
        esc_allowed = allowed_projects.replace(",", "\\,")
        esc_anchors = expected_anchors.replace(",", "\\,")
        cmd += [
            "--set", f"search.allowedProjects={esc_allowed}",
            "--set", f"search.expectedAnchorProjects={esc_anchors}",
        ]
    if extra_sets:
        for s in extra_sets:
            cmd += ["--set", s]
    cmd += ["--wait", "--timeout", "90s"]
    t0 = time.perf_counter()
    rc, _, se = run_cmd(cmd, timeout=110.0)
    # Wait briefly for Traefik endpoint propagation if needed
    return rc, round(time.perf_counter() - t0, 2), se.strip()[:300]


def scale_cluster_cpus(api_cpu: str, pg_cpu: str, api_mem: str = "2Gi", pg_mem: str = "1Gi") -> Dict[str, Any]:
    """Updates ONLY reportportal-api and reportportal-postgresql CPU limits on isolated kind-rp2607."""
    # Check current limits so we don't restart unchanged pods unnecessarily
    _, cur_api, _ = run_cmd([
        "kubectl", "get", "deploy", "reportportal-api", "-n", "reportportal",
        "-o", "jsonpath={.spec.template.spec.containers[0].resources.limits.cpu}",
    ])
    _, cur_pg, _ = run_cmd([
        "kubectl", "get", "sts", "reportportal-postgresql", "-n", "reportportal",
        "-o", "jsonpath={.spec.template.spec.containers[0].resources.limits.cpu}",
    ])
    api_changed = cur_api.strip() != str(api_cpu).strip()
    pg_changed = cur_pg.strip() != str(pg_cpu).strip()

    if pg_changed:
        patch_pg = json.dumps({
            "spec": {"template": {"spec": {"containers": [{
                "name": "postgresql",
                "resources": {
                    "limits": {"cpu": str(pg_cpu), "memory": pg_mem},
                    "requests": {"cpu": "250m", "memory": "256Mi"},
                },
            }]}}}
        })
        rc, _, se = run_cmd(["kubectl", "patch", "sts", "reportportal-postgresql", "-n", "reportportal", "--type=strategic", "-p", patch_pg])
        if rc != 0:
            raise RuntimeError(f"PG patch failed: {se}")
        rc_w, _, se_w = run_cmd(["kubectl", "rollout", "status", "sts/reportportal-postgresql", "-n", "reportportal", "--timeout=180s"], timeout=190.0)
        if rc_w != 0:
            raise RuntimeError(f"PG rollout failed: {se_w}")

    if api_changed:
        patch_api = json.dumps({
            "spec": {"template": {"spec": {"containers": [{
                "name": "api",
                "resources": {
                    "limits": {"cpu": str(api_cpu), "memory": api_mem},
                    "requests": {"cpu": "500m", "memory": "1Gi"},
                },
            }]}}}
        })
        rc, _, se = run_cmd(["kubectl", "patch", "deploy", "reportportal-api", "-n", "reportportal", "--type=strategic", "-p", patch_api])
        if rc != 0:
            raise RuntimeError(f"API patch failed: {se}")
        rc_w, _, se_w = run_cmd(["kubectl", "rollout", "status", "deploy/reportportal-api", "-n", "reportportal", "--timeout=240s"], timeout=250.0)
        if rc_w != 0:
            raise RuntimeError(f"API rollout failed: {se_w}")

    # Wait until API + UAT + DB serve 200 OK cleanly
    deadline = time.perf_counter() + 120.0
    ready = False
    while time.perf_counter() < deadline:
        try:
            _, tok = get_env_admin_token()
            st, _, _, _ = http_req("GET", "/api/v1/qi-fte-poc/launch?page.size=1", token=tok, timeout=10.0)
            if st == 200:
                ready = True
                break
        except Exception:
            pass
        time.sleep(2.0)
    if not ready:
        raise RuntimeError("Cluster did not become HTTP-ready after scaling")

    cgs = snapshot_all_cgroups()
    return {
        "apiCpuTarget": str(api_cpu),
        "pgCpuTarget": str(pg_cpu),
        "apiRestarted": api_changed,
        "pgRestarted": pg_changed,
        "apiCgroupLimitCores": cgs["api"].get("limitCores"),
        "pgCgroupLimitCores": cgs["pg"].get("limitCores"),
        "bffCgroupLimitCores": cgs["bff"].get("limitCores"),
    }


def discover_pinned_window(admin_tok: str, project: str) -> Tuple[int, int, int, str]:
    """Pins search window strictly to base (non-soak) launches and discovers a representative own iattr."""
    st, _, bd, _ = http_req(
        "GET",
        f"/api/v1/{project}/launch?page.page=1&page.size=50&page.sort=startTime,DESC&page.sort=id,DESC",
        token=admin_tok,
    )
    if st != 200 or not isinstance(bd, dict):
        raise RuntimeError(f"Failed reading base launches on {project}: HTTP {st}")
    non_soak = [l for l in (bd.get("content") or []) if not str(l.get("name") or "").startswith("soak-")]
    if not non_soak:
        raise RuntimeError(f"No non-soak base launches found on {project}")
    max_start_ms = max(parse_rp_start_ms(l.get("startTime")) for l in non_soak)
    pinned_to = max_start_ms + 60_000  # 1 min after newest base launch; strictly before new soak-* launches!
    w14_from = pinned_to - 14 * 86_400_000
    w90_from = pinned_to - 89 * 86_400_000

    # Sample first own item attribute
    lid = non_soak[0]["id"]
    _, _, ibd, _ = http_req(
        "GET",
        f"/api/v1/{project}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.size=30",
        token=admin_tok,
    )
    sample_iattr = "component:margin-calc"
    for row in (ibd or {}).get("content") or []:
        for a in row.get("attributes") or []:
            k, v = a.get("key"), a.get("value")
            if k and v and not k.startswith(("pf.seed_", "seed_")) and "," not in v:
                sample_iattr = f"{k}:{v}"
                return w14_from, w90_from, pinned_to, sample_iattr
    return w14_from, w90_from, pinned_to, sample_iattr


def run_soak_arm(
    arm_name: str,
    project: str,
    with_search: bool,
    duration_s: float,
    ingest_token: str,
    search_token: str,
    pinned_window: Tuple[int, int, int, str],
    run_tag: str,
    mode: str = "saturation",
    target_leaves_per_sec: float = 40.0,
    leaves_per_launch: int = 25,
    include_second_user: bool = True,
    scenario_token: str = "margin",
    lattr_token: str = "pf.env:sit",
    verify_readback: bool = True,
) -> Dict[str, Any]:
    assert_disposable(project)
    w14_from, w90_from, pinned_to, sample_iattr = pinned_window
    stop_evt = threading.Event()
    lock = threading.Lock()

    launch_records: List[Dict[str, Any]] = []
    write_stats = {
        "launchStartOk": 0, "itemStartOk": 0, "itemFinishOk": 0, "logOk": 0, "launchFinishOk": 0,
        "writeErrors": 0, "write5xx": 0, "ackedLeafItems": 0,
    }
    write_lat_ms: List[float] = []
    search_stats: Dict[str, Any] = {
        "primaryTotal": 0, "primary200": 0, "primary429": 0, "primary5xx": 0, "otherErr": 0,
        "complex200": 0, "general200": 0, "maxCoveredLaunches": 0,
        "primaryLatenciesMs": [], "complexLatenciesMs": [],
        "evidence200": 0, "evidenceErr": 0,
        "u2Total": 0, "u2_200": 0, "u2_429": 0, "u2_5xx": 0, "u2LatenciesMs": [],
    }
    pg_poll = {
        "samples": 0,
        "maxCrossLaunchSearch": 0,
        "maxAnyTestItemSelect": 0,
        "maxTotalActive": 0,
        "maxTotalConnections": 0,
        "waitEvents": {},
    }

    # Pacing interval per leaf per worker for fixed-rate mode (2 workers)
    leaf_interval_s = (2.0 / target_leaves_per_sec) if (mode == "fixed" and target_leaves_per_sec > 0) else 0.0

    def ingest_worker(wid: int) -> None:
        seq = 0
        next_leaf_t = time.perf_counter() + (wid - 1) * (leaf_interval_s * 0.5)
        while not stop_evt.is_set():
            seq += 1
            lname = f"soak-{run_tag}-{arm_name}-w{wid}-{seq}"
            st_l, _, bd_l, ms_l = http_req(
                "POST", f"/api/v1/{project}/launch", token=ingest_token,
                body={
                    "name": lname,
                    "startTime": iso_now_ms(),
                    "mode": "DEFAULT",
                    "attributes": [
                        {"key": "pf.env", "value": "soak"},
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
                write_lat_ms.append(ms_l)
            acked_here = 0
            for i in range(leaves_per_launch):
                if stop_evt.is_set() and i >= 1:
                    break
                if leaf_interval_s > 0:
                    now_t = time.perf_counter()
                    if next_leaf_t > now_t:
                        if stop_evt.wait(next_leaf_t - now_t):
                            break
                    next_leaf_t = max(next_leaf_t + leaf_interval_s, time.perf_counter() - 0.05)
                st_i, _, bd_i, ms_i = http_req(
                    "POST", f"/api/v1/{project}/item", token=ingest_token,
                    body={
                        "name": f"soak_case_{seq}_{i}",
                        "startTime": iso_now_ms(),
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
                    write_lat_ms.append(ms_i)
                is_fail = (i % 10 == 0)
                if is_fail:
                    st_lg, _, _, ms_lg = http_req(
                        "POST", f"/api/v1/{project}/log", token=ingest_token,
                        body={
                            "launchUuid": luuid,
                            "itemUuid": iuuid,
                            "time": iso_now_ms(),
                            "message": "Assertion failed in soak verification step",
                            "level": "ERROR",
                        },
                        timeout=15.0,
                    )
                    if st_lg in (200, 201):
                        with lock:
                            write_stats["logOk"] += 1
                            write_lat_ms.append(ms_lg)
                st_fi, _, _, ms_fi = http_req(
                    "PUT", f"/api/v1/{project}/item/{iuuid}", token=ingest_token,
                    body={"endTime": iso_now_ms(), "status": "FAILED" if is_fail else "PASSED", "launchUuid": luuid},
                    timeout=15.0,
                )
                if st_fi in (200, 201):
                    acked_here += 1
                    with lock:
                        write_stats["itemFinishOk"] += 1
                        write_stats["ackedLeafItems"] += 1
                        write_lat_ms.append(ms_fi)
                else:
                    with lock:
                        write_stats["writeErrors"] += 1
                        if st_fi >= 500:
                            write_stats["write5xx"] += 1
            st_fl, _, _, ms_fl = http_req(
                "PUT", f"/api/v1/{project}/launch/{luuid}/finish", token=ingest_token,
                body={"endTime": iso_now_ms()},
                timeout=15.0,
            )
            with lock:
                if st_fl in (200, 201):
                    write_stats["launchFinishOk"] += 1
                    write_lat_ms.append(ms_fl)
                else:
                    write_stats["writeErrors"] += 1
                launch_records.append({"uuid": luuid, "ackedLeaves": acked_here})

    def primary_search_worker() -> None:
        # 10-step cycle matching QA rc2 §10.4 (~40 req/min combined, ~11% complex lattr+iattr, ~10% evidence preview)
        q_failed_14 = f"status=FAILED&fromMs={w14_from}&toMs={pinned_to}&pageSize=50"
        q_scenario = f"scenarioName={urllib.parse.quote(scenario_token)}&fromMs={w90_from}&toMs={pinned_to}&pageSize=50"
        q_lattr = f"lattr={urllib.parse.quote(lattr_token)}&fromMs={w90_from}&toMs={pinned_to}&pageSize=50"
        q_complex = f"lattr={urllib.parse.quote(lattr_token)}&iattr={urllib.parse.quote(sample_iattr)}&fromMs={w90_from}&toMs={pinned_to}&pageSize=50"
        q_pathd = f"status=FAILED&fromMs={w90_from}&toMs={pinned_to}&pageSize=50&fallbackMode=bounded_path_d"

        idx = 0
        last_cursor: Optional[str] = None
        last_qs: Optional[str] = None
        last_hit: Optional[Tuple[int, int]] = None
        while not stop_evt.is_set():
            step = idx % 10
            idx += 1
            is_complex = False
            if step == 9 and last_hit is not None:
                ste, _, _, mse = http_req(
                    "GET",
                    f"/portfolio/api/projects/{project}/items/{last_hit[1]}/evidence?launchId={last_hit[0]}&mode=search_preview",
                    token=search_token,
                    timeout=15.0,
                )
                with lock:
                    if ste == 200:
                        search_stats["evidence200"] += 1
                    else:
                        search_stats["evidenceErr"] += 1
                if stop_evt.wait(0.35):
                    break
                continue
            elif step in (2, 6) and last_cursor and last_qs:
                qs = f"{last_qs}&cursor={urllib.parse.quote(last_cursor)}"
            elif step == 0:
                qs, last_qs, last_cursor = q_failed_14, q_failed_14, None
            elif step == 1:
                qs, last_qs, last_cursor = q_scenario, q_scenario, None
            elif step == 3:
                qs, last_qs, last_cursor, is_complex = q_complex, q_complex, None, True
            elif step == 4:
                qs, last_qs, last_cursor = q_lattr, q_lattr, None
            elif step == 5:
                qs, last_qs, last_cursor = q_failed_14, q_failed_14, None
            elif step == 7:
                qs, last_qs, last_cursor = q_scenario, q_scenario, None
            elif step == 8:
                qs, last_qs, last_cursor = q_pathd, q_pathd, None
            else:
                qs, last_qs, last_cursor = q_failed_14, q_failed_14, None

            st, _, bd, ms = http_req(
                "GET",
                f"/portfolio/api/projects/{project}/executions/search",
                token=search_token,
                raw_query=qs,
                timeout=20.0,
            )
            with lock:
                search_stats["primaryTotal"] += 1
                if st == 200:
                    search_stats["primary200"] += 1
                    search_stats["primaryLatenciesMs"].append(ms)
                    if is_complex:
                        search_stats["complex200"] += 1
                        search_stats["complexLatenciesMs"].append(ms)
                    else:
                        search_stats["general200"] += 1
                    cov_n = ((bd or {}).get("coverage") or {}).get("coveredLaunchCount") or 0
                    if cov_n > search_stats["maxCoveredLaunches"]:
                        search_stats["maxCoveredLaunches"] = int(cov_n)
                elif st == 429:
                    search_stats["primary429"] += 1
                elif st >= 500 or st == 0:
                    search_stats["primary5xx"] += 1
                else:
                    search_stats["otherErr"] += 1
            if st == 200 and isinstance(bd, dict):
                pag = bd.get("pagination") or {}
                # Do not chain cursor off complex iattr so step 6 stays general cursor flip
                last_cursor = pag.get("nextCursor") if (pag.get("hasNext") and not is_complex) else None
                its = bd.get("items") or []
                if its:
                    last_hit = (int(its[0]["launchId"]), int(its[0]["itemId"]))
            # Target ~1.5 s cadence per search (matching QA rc2 §10.4 ~0.65 rps combined)
            sleep_s = max(0.15, 1.5 - (ms / 1000.0))
            if stop_evt.wait(sleep_s):
                break

    def second_user_worker() -> None:
        qs = f"status=FAILED&fromMs={w14_from}&toMs={pinned_to}&pageSize=50"
        if stop_evt.wait(6.0):
            return
        while not stop_evt.is_set():
            st, _, _, ms = http_req(
                "GET",
                f"/portfolio/api/projects/{project}/executions/search",
                token=search_token,
                raw_query=qs,
                timeout=20.0,
            )
            with lock:
                search_stats["u2Total"] += 1
                if st == 200:
                    search_stats["u2_200"] += 1
                    search_stats["u2LatenciesMs"].append(ms)
                elif st == 429:
                    search_stats["u2_429"] += 1
                else:
                    search_stats["u2_5xx"] += 1
            if stop_evt.wait(12.0):
                break

    def pg_poll_worker() -> None:
        q = (
            "SELECT "
            "count(*) FILTER (WHERE state='active' AND pid<>pg_backend_pid())||'|'||"
            "count(*) FILTER (WHERE pid<>pg_backend_pid())||'|'||"
            "count(*) FILTER (WHERE state='active' AND pid<>pg_backend_pid() AND query ILIKE '%test_item%' AND query ILIKE '%launches%')||'|'||"
            "count(*) FILTER (WHERE state='active' AND pid<>pg_backend_pid() AND query ILIKE '%select%test_item%')||'|'||"
            "COALESCE(string_agg(COALESCE(wait_event_type||':'||wait_event, 'CPU'), ',') FILTER (WHERE state='active' AND pid<>pg_backend_pid()), '') "
            "FROM pg_stat_activity WHERE datname='reportportal';"
        )
        while not stop_evt.is_set():
            rc, so, _ = pg_sql(q, timeout=8.0)
            if rc == 0 and so.strip():
                parts = so.strip().split("|")
                if len(parts) == 5:
                    tot_act = int(parts[0]) if parts[0].isdigit() else 0
                    tot_conn = int(parts[1]) if parts[1].isdigit() else 0
                    xsearch = int(parts[2]) if parts[2].isdigit() else 0
                    any_ti = int(parts[3]) if parts[3].isdigit() else 0
                    waits = [w for w in parts[4].split(",") if w]
                    with lock:
                        pg_poll["samples"] += 1
                        pg_poll["maxTotalActive"] = max(pg_poll["maxTotalActive"], tot_act)
                        pg_poll["maxTotalConnections"] = max(pg_poll["maxTotalConnections"], tot_conn)
                        pg_poll["maxCrossLaunchSearch"] = max(pg_poll["maxCrossLaunchSearch"], xsearch)
                        pg_poll["maxAnyTestItemSelect"] = max(pg_poll["maxAnyTestItemSelect"], any_ti)
                        we = pg_poll["waitEvents"]
                        for w in waits:
                            we[w] = we.get(w, 0) + 1
            stop_evt.wait(1.0)

    cg_before = snapshot_all_cgroups()
    pg_before = read_pg_db_stats()
    t0 = time.perf_counter()

    threads = [
        threading.Thread(target=ingest_worker, args=(1,), daemon=True),
        threading.Thread(target=ingest_worker, args=(2,), daemon=True),
        threading.Thread(target=pg_poll_worker, daemon=True),
    ]
    if with_search:
        threads.append(threading.Thread(target=primary_search_worker, daemon=True))
        if include_second_user:
            threads.append(threading.Thread(target=second_user_worker, daemon=True))

    for th in threads:
        th.start()
    time.sleep(duration_s)
    stop_evt.set()
    for th in threads:
        th.join(timeout=25.0)

    elapsed_s = time.perf_counter() - t0
    cg_after = snapshot_all_cgroups()
    pg_after = read_pg_db_stats()

    readback_total = 0
    readback_mismatches = 0
    if verify_readback and launch_records:
        def check_one(rec: Dict[str, Any]) -> Tuple[int, int]:
            stl, _, bdl, _ = http_req("GET", f"/api/v1/{project}/launch/uuid/{rec['uuid']}", token=ingest_token)
            if stl == 200 and isinstance(bdl, dict) and bdl.get("id"):
                lid = bdl["id"]
                strb, _, bdrb, _ = http_req(
                    "GET",
                    f"/api/v1/{project}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&page.size=1",
                    token=ingest_token,
                )
                cnt = int(((bdrb or {}).get("page") or {}).get("totalElements", 0)) if strb == 200 and isinstance(bdrb, dict) else 0
                return cnt, (0 if cnt == rec["ackedLeaves"] else 1)
            return 0, 1
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            for cnt, mm in ex.map(check_one, launch_records):
                readback_total += cnt
                readback_mismatches += mm
    else:
        readback_total = write_stats["ackedLeafItems"]

    cleaned = cleanup_soak_launches(ingest_token, project)

    total_writes = (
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
        "mode": mode,
        "targetLeavesPerSec": target_leaves_per_sec if mode == "fixed" else None,
        "actualElapsedSec": round(elapsed_s, 2),
        "launchesReported": len(launch_records),
        "ackedLeafItems": acked,
        "readbackLeafItems": readback_total,
        "readbackMismatches": readback_mismatches,
        "readbackIntegrityPct": round((readback_total / acked) * 100.0, 3) if acked > 0 else 0.0,
        "leafItemsPerSec": round(readback_total / elapsed_s, 3),
        "totalHttpWriteReceipts": total_writes,
        "httpWritesPerSec": round(total_writes / elapsed_s, 3),
        "writeLatency": summarize_latencies(write_lat_ms),
        "writeErrors": write_stats["writeErrors"],
        "write5xx": write_stats["write5xx"],
        "cleanedAfterArm": cleaned,
        "cgroups": diff_cgroups(cg_before, cg_after, elapsed_s),
        "pgDbDelta": diff_pg_db_stats(pg_before, pg_after),
        "pgActivity": pg_poll,
        "searchSummary": {
            "primaryTotal": search_stats["primaryTotal"],
            "primary200": search_stats["primary200"],
            "primary429": search_stats["primary429"],
            "primary5xx": search_stats["primary5xx"],
            "otherErr": search_stats["otherErr"],
            "complex200": search_stats["complex200"],
            "general200": search_stats["general200"],
            "maxCoveredLaunches": search_stats["maxCoveredLaunches"],
            "primaryLatency": summarize_latencies(search_stats["primaryLatenciesMs"]),
            "complexLatencyUnderSoak": summarize_latencies(search_stats["complexLatenciesMs"]),
            "evidence200": search_stats["evidence200"],
            "evidenceErr": search_stats["evidenceErr"],
            "secondUser": {
                "total": search_stats["u2Total"],
                "http200": search_stats["u2_200"],
                "http429": search_stats["u2_429"],
                "http5xx": search_stats["u2_5xx"],
                "latency": summarize_latencies(search_stats["u2LatenciesMs"]),
            },
            "achievedSearchRps": round((search_stats["primaryTotal"] + search_stats["u2Total"]) / elapsed_s, 3),
        } if with_search else None,
    }


def aggregate_abab(arms: List[Dict[str, Any]], label: str, api_cpu: str, pg_cpu: str, max_launches: int, mode: str, target_lps: Optional[float]) -> Dict[str, Any]:
    a_arms = [a for a in arms if not a["withSearch"]]
    b_arms = [a for a in arms if a["withSearch"]]
    a_lps = [a["leafItemsPerSec"] for a in a_arms]
    b_lps = [a["leafItemsPerSec"] for a in b_arms]
    mean_a = statistics.mean(a_lps)
    mean_b = statistics.mean(b_lps)
    drop_pct = ((mean_a - mean_b) / mean_a) * 100.0 if mean_a > 0 else 0.0
    p1_drop = ((arms[0]["leafItemsPerSec"] - arms[1]["leafItemsPerSec"]) / arms[0]["leafItemsPerSec"]) * 100.0
    p2_drop = ((arms[2]["leafItemsPerSec"] - arms[3]["leafItemsPerSec"]) / arms[2]["leafItemsPerSec"]) * 100.0
    cv_pct = (statistics.stdev(a_lps) / mean_a) * 100.0 if len(a_lps) > 1 and mean_a > 0 else 0.0

    a_wps = statistics.mean([a["httpWritesPerSec"] for a in a_arms])
    b_wps = statistics.mean([a["httpWritesPerSec"] for a in b_arms])
    drop_wr_pct = ((a_wps - b_wps) / a_wps) * 100.0 if a_wps > 0 else 0.0

    a_wp50 = round(statistics.mean([a["writeLatency"]["p50Ms"] or 0 for a in a_arms]), 2)
    b_wp50 = round(statistics.mean([a["writeLatency"]["p50Ms"] or 0 for a in b_arms]), 2)
    a_wp95 = round(statistics.mean([a["writeLatency"]["p95Ms"] or 0 for a in a_arms]), 2)
    b_wp95 = round(statistics.mean([a["writeLatency"]["p95Ms"] or 0 for a in b_arms]), 2)

    p_tot = sum(a["searchSummary"]["primaryTotal"] for a in b_arms)
    p_429 = sum(a["searchSummary"]["primary429"] for a in b_arms)
    p_5xx = sum(a["searchSummary"]["primary5xx"] for a in b_arms)
    u2_tot = sum(a["searchSummary"]["secondUser"]["total"] for a in b_arms)
    u2_429 = sum(a["searchSummary"]["secondUser"]["http429"] for a in b_arms)
    u2_5xx = sum(a["searchSummary"]["secondUser"]["http5xx"] for a in b_arms)
    comb_tot = p_tot + u2_tot
    comb_429 = p_429 + u2_429
    comb_5xx = p_5xx + u2_5xx
    w_5xx = sum(a["write5xx"] for a in arms)
    acked = sum(a["ackedLeafItems"] for a in arms)
    rb = sum(a["readbackLeafItems"] for a in arms)
    mm = sum(a["readbackMismatches"] for a in arms)
    peak_xs = max(a["pgActivity"]["maxCrossLaunchSearch"] for a in b_arms)
    max_cov = max(a["searchSummary"]["maxCoveredLaunches"] for a in b_arms)
    srps = round(statistics.mean([a["searchSummary"]["achievedSearchRps"] for a in b_arms]), 3)

    def avg_cg(group: List[Dict[str, Any]], comp: str, field: str) -> Optional[float]:
        vs = [g["cgroups"][comp][field] for g in group if g["cgroups"].get(comp, {}).get(field) is not None]
        return round(statistics.mean(vs), 2) if vs else None

    cpx_max = max((a["searchSummary"]["complexLatencyUnderSoak"]["maxMs"] or 0 for a in b_arms), default=0)
    cpx_p50_vals = [a["searchSummary"]["complexLatencyUnderSoak"]["p50Ms"] for a in b_arms if a["searchSummary"]["complexLatencyUnderSoak"]["p50Ms"] is not None]
    prim_p50_vals = [a["searchSummary"]["primaryLatency"]["p50Ms"] for a in b_arms if a["searchSummary"]["primaryLatency"]["p50Ms"] is not None]
    prim_p95_vals = [a["searchSummary"]["primaryLatency"]["p95Ms"] for a in b_arms if a["searchSummary"]["primaryLatency"]["p95Ms"] is not None]
    prim_max = max((a["searchSummary"]["primaryLatency"]["maxMs"] or 0 for a in b_arms), default=0)

    p429_pct = round((p_429 / p_tot) * 100.0, 2) if p_tot else 0.0
    c429_pct = round((comb_429 / comb_tot) * 100.0, 2) if comb_tot else 0.0

    temp_mb_a = round(statistics.mean([(a["pgDbDelta"] or {}).get("tempMb", 0.0) for a in a_arms]), 1)
    temp_mb_b = round(statistics.mean([(a["pgDbDelta"] or {}).get("tempMb", 0.0) for a in b_arms]), 1)

    return {
        "label": label,
        "executedAt": utc_now(),
        "apiCpu": str(api_cpu),
        "pgCpu": str(pg_cpu),
        "maxLaunches": max_launches,
        "maxCoveredLaunches": max_cov,
        "mode": mode,
        "targetLeavesPerSec": target_lps,
        "meanBaselineLeavesPerSec": round(mean_a, 3),
        "meanSearchLeavesPerSec": round(mean_b, 3),
        "leafDropPct": round(drop_pct, 2),
        "pair1DropPct": round(p1_drop, 2),
        "pair2DropPct": round(p2_drop, 2),
        "baselineCvPct": round(cv_pct, 2),
        "meanBaselineWritesPerSec": round(a_wps, 3),
        "meanSearchWritesPerSec": round(b_wps, 3),
        "writesDropPct": round(drop_wr_pct, 2),
        "writeLatP50Ms": {"armA": a_wp50, "armB": b_wp50},
        "writeLatP95Ms": {"armA": a_wp95, "armB": b_wp95},
        "searchAchievedRps": srps,
        "primarySearchReq": p_tot,
        "primary429": p_429,
        "primary429Pct": p429_pct,
        "combinedSearchReq": comb_tot,
        "combined429": comb_429,
        "combined429Pct": c429_pct,
        "search5xx": comb_5xx,
        "write5xx": w_5xx,
        "searchP50Ms": round(statistics.mean(prim_p50_vals), 1) if prim_p50_vals else None,
        "searchP95Ms": round(max(prim_p95_vals), 1) if prim_p95_vals else None,
        "searchMaxMs": round(prim_max, 1),
        "complexP50Ms": round(statistics.mean(cpx_p50_vals), 1) if cpx_p50_vals else None,
        "complexMaxMs": round(cpx_max, 1),
        "totalAckedLeaves": acked,
        "totalReadbackLeaves": rb,
        "readbackMismatches": mm,
        "readbackIntegrityPct": round((rb / acked) * 100.0, 3) if acked else 0.0,
        "peakPgCrossLaunchSearch": peak_xs,
        "pgTempSpillMbPerArm": {"armA": temp_mb_a, "armB": temp_mb_b},
        "cpuSummary": {
            comp: {
                "armA_cores": avg_cg(a_arms, comp, "coresUsed"),
                "armA_utilPct": avg_cg(a_arms, comp, "utilOfLimitPct"),
                "armA_throttledPct": avg_cg(a_arms, comp, "throttledPeriodsPct"),
                "armB_cores": avg_cg(b_arms, comp, "coresUsed"),
                "armB_utilPct": avg_cg(b_arms, comp, "utilOfLimitPct"),
                "armB_throttledPct": avg_cg(b_arms, comp, "throttledPeriodsPct"),
                "armB_memMb": avg_cg(b_arms, comp, "memMb"),
            }
            for comp in ("api", "pg", "bff", "traefik", "uat")
        },
        "gates": {
            "RG01_dropLe10": drop_pct <= 10.0,
            "RG02_prim429Lt5": p429_pct < 5.0,
            "RG02_comb429Lt5": c429_pct < 5.0,
            "RG05_zero5xx": (comb_5xx == 0 and w_5xx == 0),
            "RG06_peakPgLe1": peak_xs <= 1,
            "RG07_readback100": (rb == acked and mm == 0 and acked > 0),
        },
    }


def phase_soak_point(args: argparse.Namespace) -> None:
    results = load_results()
    _, admin_tok = get_env_admin_token()
    project = args.project
    assert_disposable(project)

    # Optionally scale API/PG first
    scale_info = None
    if args.scale:
        scale_info = scale_cluster_cpus(args.api_cpu, args.pg_cpu)
        print(f"[scale] {scale_info}", flush=True)

    # Optionally set Helm maxLaunches
    if args.set_helm:
        allowed = "qi-fte-poc,qi-ui-stress-validation,clearing,nick_personal"
        anchors = "qi-fte-poc"
        if project == "qi-fte-dense-poc" or args.include_dense_allowlist:
            allowed += ",qi-fte-dense-poc"
            anchors += ",qi-fte-dense-poc"
        rc_h, h_s, h_err = helm_set_search(
            image_tag=args.image_tag,
            enabled=True,
            max_launches=args.max_launches,
            allowed_projects=allowed,
            expected_anchors=anchors,
            heavy_hold_ms=args.heavy_hold_ms,
        )
        if rc_h != 0:
            raise RuntimeError(f"Helm upgrade failed: {h_err}")
        time.sleep(1.5)
        print(f"[helm] maxLaunches={args.max_launches} ready in {h_s}s", flush=True)

    cleanup_soak_launches(admin_tok, project)
    ensure_anchor_filter(admin_tok, project)
    pinned = discover_pinned_window(admin_tok, project)
    mem_login, search_tok = create_disposable_member(admin_tok, project)
    run_tag = secrets.token_hex(2)
    try:
        if args.warmup_sec > 0:
            print(f"[warmup] {args.warmup_sec}s on {project} (discarded)...", flush=True)
            _ = run_soak_arm(
                "warmup", project, True, args.warmup_sec, admin_tok, search_tok, pinned, run_tag,
                mode="saturation", leaves_per_launch=25, include_second_user=False, verify_readback=False,
                scenario_token=args.scenario_token, lattr_token=args.lattr_token,
            )
            time.sleep(3.0)

        arms = []
        for arm_name, with_search in [("A1", False), ("B1", True), ("A2", False), ("B2", True)]:
            print(f"[{args.label}] running {arm_name} ({args.arm_sec}s, search={with_search}, mode={args.mode})...", flush=True)
            arm = run_soak_arm(
                arm_name, project, with_search, args.arm_sec, admin_tok, search_tok, pinned, run_tag,
                mode=args.mode, target_leaves_per_sec=args.target_lps, leaves_per_launch=25,
                include_second_user=True, scenario_token=args.scenario_token, lattr_token=args.lattr_token,
                verify_readback=True,
            )
            arms.append(arm)
            cg = arm["cgroups"]
            print(
                f"  -> {arm_name}: {arm['leafItemsPerSec']:.1f} l/s ({arm['httpWritesPerSec']:.1f} wr/s) "
                f"rb={arm['readbackLeafItems']}/{arm['ackedLeafItems']} "
                f"api={cg['api'].get('coresUsed')}c(thr={cg['api'].get('throttledPeriodsPct')}%) "
                f"pg={cg['pg'].get('coresUsed')}c(thr={cg['pg'].get('throttledPeriodsPct')}%) "
                f"bff={cg['bff'].get('coresUsed')}c "
                f"temp={(arm['pgDbDelta'] or {}).get('tempMb')}MB",
                flush=True,
            )
            if arm_name != "B2":
                time.sleep(6.0)

        agg = aggregate_abab(
            arms, args.label, args.api_cpu, args.pg_cpu, args.max_launches,
            args.mode, args.target_lps if args.mode == "fixed" else None,
        )
        entry = {"scaleInfo": scale_info, "aggregate": agg, "arms": arms}
        bucket = "partB_fixedRateMatrix" if args.mode == "fixed" else (
            "partC_dense" if project == "qi-fte-dense-poc" else "partB_saturationMatrix"
        )
        if bucket == "partC_dense":
            results.setdefault("partC_dense", {}).setdefault("soaks", {})[args.label] = entry
        else:
            results.setdefault(bucket, {})[args.label] = entry
        save_results(results)
        print(
            f"[SUMMARY {args.label}] drop={agg['leafDropPct']}% (p1={agg['pair1DropPct']}%, p2={agg['pair2DropPct']}%, CV={agg['baselineCvPct']}%) "
            f"429={agg['primary429Pct']}%/{agg['combined429Pct']}% 5xx={agg['search5xx']} "
            f"cpxMax={agg['complexMaxMs']}ms pgPeak={agg['peakPgCrossLaunchSearch']} gates={agg['gates']}",
            flush=True,
        )
    finally:
        cleanup_soak_launches(admin_tok, project)
        if mem_login:
            delete_disposable_user(admin_tok, mem_login)


def phase_seed_dense(args: argparse.Namespace) -> None:
    """Seeds disposable qi-fte-dense-poc with N x cases_per_launch realistic Shared System Test Launches."""
    project = "qi-fte-dense-poc"
    assert_disposable(project)
    admin_user, admin_tok = get_env_admin_token()
    n_launches = args.launches
    suites_per_launch = 8
    cases_per_suite = args.cases_per_launch // suites_per_launch
    assert suites_per_launch * cases_per_suite == args.cases_per_launch, "cases_per_launch must be divisible by 8"

    # Check if project exists
    st_p, _, _, _ = http_req("GET", f"/api/v1/project/{project}", token=admin_tok)
    if st_p != 200:
        st_c, _, bd_c, _ = http_req(
            "POST", "/api/v1/project", token=admin_tok,
            body={"entryType": "INTERNAL", "projectName": project},
        )
        if st_c not in (200, 201):
            raise RuntimeError(f"Failed creating project {project}: HTTP {st_c}")
        print(f"[seed-dense] created project {project}", flush=True)

    # Ensure admin_user assigned as PROJECT_MANAGER
    http_req("PUT", f"/api/v1/project/{project}/assign", token=admin_tok, body={"userNames": {admin_user: "PROJECT_MANAGER"}})

    # Check existing launches
    st_ex, _, bd_ex, _ = http_req("GET", f"/api/v1/{project}/launch?page.size=50", token=admin_tok)
    existing = ((bd_ex or {}).get("page") or {}).get("totalElements", 0) if st_ex == 200 and isinstance(bd_ex, dict) else 0
    if existing >= n_launches and not args.force:
        print(f"[seed-dense] {project} already has {existing} launches; ensuring anchor filter...", flush=True)
        af = ensure_anchor_filter(admin_tok, project)
        print(f"[seed-dense] anchor filter id={af.get('id')}", flush=True)
        return

    parsed = urllib.parse.urlparse(BASE_URL)
    host = parsed.hostname or "rp-2607.localhost"
    port = parsed.port or 80

    components = [
        "margin-calc", "settlement-dvp", "collateral-val", "risk-var",
        "oms-router", "fix-gateway", "clearing-eod", "recon-ledger",
    ]
    instruments = ["IRS", "CDS", "FX_FWD", "EQUITY", "BOND", "REPO", "FUTURES", "OPTION"]
    layers = ["api", "e2e", "fix", "batch"]
    severities = ["critical", "high", "medium", "low"]
    defects = ["pb001", "ab001", "si001", "ti001"]
    envs = ["sit", "uat"]

    base_now = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=12)
    t_seed_start = time.perf_counter()

    def make_conn() -> http.client.HTTPConnection:
        return http.client.HTTPConnection(host, port, timeout=30)

    def ka_req(conn: http.client.HTTPConnection, method: str, path: str, body: Any) -> Tuple[int, Any, http.client.HTTPConnection]:
        payload = json.dumps(body).encode("utf-8")
        hdrs = {
            "Authorization": f"Bearer {admin_tok}",
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Connection": "keep-alive",
        }
        for attempt in range(3):
            try:
                conn.request(method, path, body=payload, headers=hdrs)
                resp = conn.getresponse()
                raw = resp.read()
                if resp.status in (200, 201):
                    return resp.status, json.loads(raw) if raw else None, conn
                if resp.status >= 500 and attempt < 2:
                    time.sleep(0.2 * (attempt + 1))
                    continue
                return resp.status, None, conn
            except Exception:
                try:
                    conn.close()
                except Exception:
                    pass
                conn = make_conn()
                time.sleep(0.1)
        return 0, None, conn

    def seed_one_launch(l_idx: int) -> Dict[str, Any]:
        # Spread across last 10 days (oldest first -> launch numbers 1..10 monotonic with startTime)
        l_start = base_now - dt.timedelta(days=(n_launches - 1 - l_idx))
        l_start_iso = l_start.strftime("%Y-%m-%dT%H:%M:%S.000Z")
        env_val = envs[l_idx % 2]
        cycle_id = f"202612{l_idx+1:02d}-eod"
        conn = make_conn()
        try:
            st_l, bd_l, conn = ka_req(conn, "POST", f"/api/v1/{project}/launch", {
                "name": "shared-system-test-eod",
                "startTime": l_start_iso,
                "mode": "DEFAULT",
                "description": "Shared System Test Launch (dense multi-instrument cohort, Stage 2.1 H-03)",
                "attributes": [
                    {"key": "pf.env", "value": env_val},
                    {"key": "pf.stream", "value": "shared-system-test"},
                    {"key": "pf.run_type", "value": "regression"},
                    {"key": "pf.scope", "value": "full-1600"},
                    {"key": "cycle_id", "value": cycle_id},
                    {"key": "release", "value": f"2026.12.{l_idx // 3 + 1}"},
                    {"key": "region", "value": "apac" if l_idx % 2 == 0 else "emea"},
                    {"key": "tier", "value": "shared-dense"},
                    {"value": "eod-shared"},
                    {"value": "system-regression"},
                ],
            })
            assert st_l in (200, 201) and bd_l and bd_l.get("id"), f"launch start failed l={l_idx} st={st_l}"
            luuid = bd_l["id"]
        finally:
            conn.close()

        # Seed 8 suites concurrently (4 threads per launch)
        def seed_suite(s_idx: int) -> Tuple[int, int, int]:
            c = make_conn()
            comp = components[s_idx]
            inst = instruments[s_idx]
            s_start = l_start + dt.timedelta(seconds=s_idx * 5)
            try:
                st_s, bd_s, c = ka_req(c, "POST", f"/api/v1/{project}/item", {
                    "name": f"Suite_{comp}_{inst}",
                    "startTime": s_start.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
                    "type": "SUITE",
                    "launchUuid": luuid,
                    "hasStats": True,
                })
                assert st_s in (200, 201) and bd_s, f"suite start failed {st_s}"
                suuid = bd_s["id"]
                created_cnt = 0
                fail_cnt = 0
                retry_cnt = 0
                for j in range(cases_per_suite):
                    global_case = s_idx * cases_per_suite + j
                    t_item = s_start + dt.timedelta(milliseconds=(j + 1) * 80)
                    t_end = t_item + dt.timedelta(milliseconds=45 + (j % 30))
                    is_retry = (global_case % 25 == 0)  # 4% retries
                    is_fail = (global_case % 10 == 0)   # 10% failed
                    is_skip = (not is_fail and global_case % 33 == 0)  # ~3% skipped
                    status = "FAILED" if is_fail else ("SKIPPED" if is_skip else "PASSED")
                    tc_id = f"SYS-{inst}-{global_case:04d}"
                    layer = layers[j % len(layers)]
                    sev = severities[j % len(severities)]
                    item_attrs = [
                        {"key": "component", "value": comp},
                        {"key": "instrument", "value": inst},
                        {"key": "layer", "value": layer},
                        {"key": "severity", "value": sev},
                    ]
                    if j % 20 == 0:
                        item_attrs.append({"value": "eod-critical"})
                    if is_retry:
                        item_attrs.append({"value": "flaky-watch"})
                    item_name = f"verify_{comp}_{inst}_margin_settlement_case_{global_case:04d}"
                    body_start: Dict[str, Any] = {
                        "name": item_name,
                        "startTime": t_item.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
                        "type": "STEP",
                        "launchUuid": luuid,
                        "testCaseId": tc_id,
                        "hasStats": True,
                        "attributes": item_attrs,
                    }
                    if is_retry:
                        # First failed attempt with same uniqueId/testCaseId via retry=true on 2nd attempt
                        st_r, bd_r, c = ka_req(c, "POST", f"/api/v1/{project}/item/{suuid}", body_start)
                        if st_r in (200, 201) and bd_r:
                            ruuid = bd_r["id"]
                            ka_req(c, "PUT", f"/api/v1/{project}/item/{ruuid}", {
                                "endTime": t_item.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
                                "status": "FAILED",
                                "launchUuid": luuid,
                            })
                            body_start["retry"] = True
                            body_start["retryOf"] = ruuid
                            body_start["startTime"] = (t_item + dt.timedelta(milliseconds=10)).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
                            retry_cnt += 1

                    st_i, bd_i, c = ka_req(c, "POST", f"/api/v1/{project}/item/{suuid}", body_start)
                    if st_i not in (200, 201) or not bd_i:
                        continue
                    iuuid = bd_i["id"]
                    if is_fail:
                        fail_cnt += 1
                        # Multi-line realistic assertion log on failed cases (every 2nd failed case gets 2 log lines)
                        msg = (
                            f"AssertionError: {inst} {comp} valuation mismatch on {tc_id}\n"
                            f"  expected: 104520.50 USD (cycle={cycle_id})\n"
                            f"  actual:   104518.75 USD (delta=-1.75)\n"
                            f"  at com.posttrade.{comp.replace('-','.')}.Check.verify(Check.java:{100 + j})"
                        )
                        ka_req(c, "POST", f"/api/v1/{project}/log", {
                            "launchUuid": luuid, "itemUuid": iuuid,
                            "time": t_end.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
                            "message": msg, "level": "ERROR",
                        })
                    fin_body: Dict[str, Any] = {
                        "endTime": t_end.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
                        "status": status,
                        "launchUuid": luuid,
                    }
                    if is_fail:
                        fin_body["issue"] = {"issueType": defects[(l_idx + j) % len(defects)]}
                    st_f, _, c = ka_req(c, "PUT", f"/api/v1/{project}/item/{iuuid}", fin_body)
                    if st_f in (200, 201):
                        created_cnt += 1

                s_end = s_start + dt.timedelta(seconds=20)
                ka_req(c, "PUT", f"/api/v1/{project}/item/{suuid}", {
                    "endTime": s_end.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
                    "status": "FAILED" if fail_cnt > 0 else "PASSED",
                    "launchUuid": luuid,
                })
                return created_cnt, fail_cnt, retry_cnt
            finally:
                c.close()

        tot_c = tot_f = tot_r = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            for cc, ff, rr in ex.map(seed_suite, range(suites_per_launch)):
                tot_c += cc
                tot_f += ff
                tot_r += rr

        conn2 = make_conn()
        try:
            l_end = l_start + dt.timedelta(minutes=2)
            ka_req(conn2, "PUT", f"/api/v1/{project}/launch/{luuid}/finish", {
                "endTime": l_end.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
            })
        finally:
            conn2.close()
        return {"index": l_idx + 1, "env": env_val, "leaves": tot_c, "failed": tot_f, "retries": tot_r}

    # Seed 2 launches in parallel (total 8 HTTP keep-alive writers)
    summaries = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as lex:
        for res in lex.map(seed_one_launch, range(n_launches)):
            summaries.append(res)
            print(f"[seed-dense] launch {res['index']}/{n_launches} done: leaves={res['leaves']} failed={res['failed']} retries={res['retries']} ({time.perf_counter()-t_seed_start:.1f}s)", flush=True)

    af = ensure_anchor_filter(admin_tok, project)

    # Verify via RP API
    time.sleep(1.0)
    _, _, lbd, _ = http_req("GET", f"/api/v1/{project}/launch?page.size=20&page.sort=startTime,DESC", token=admin_tok)
    l_stats = []
    for l in (lbd or {}).get("content") or []:
        ex = ((l.get("statistics") or {}).get("executions") or {})
        l_stats.append({"id": l["id"], "number": l["number"], "status": l["status"], "total": ex.get("total"), "failed": ex.get("failed"), "skipped": ex.get("skipped")})

    results = load_results()
    results.setdefault("partC_dense", {})["dataset"] = {
        "project": project,
        "seededAt": utc_now(),
        "seedElapsedSec": round(time.perf_counter() - t_seed_start, 1),
        "launchCount": len(l_stats),
        "totalStatCases": sum(int(x["total"] or 0) for x in l_stats),
        "anchorFilterId": af.get("id"),
        "anchorFilterName": af.get("name"),
        "launches": l_stats,
    }
    save_results(results)
    print(f"[seed-dense] COMPLETE: {len(l_stats)} launches, {sum(int(x['total'] or 0) for x in l_stats)} stat cases, filterId={af.get('id')} in {time.perf_counter()-t_seed_start:.1f}s", flush=True)


def phase_bench_dense(args: argparse.Namespace) -> None:
    """Benchmarks qi-ui-stress-validation (read-only 4x2000) & qi-fte-dense-poc (1,3,5,8,10 x 1600)."""
    results = load_results()
    _, admin_tok = get_env_admin_token()

    # 1. Read-only probes on qi-ui-stress-validation (4 x 2,000 = 8,000 cases, Path D)
    _, _, u_bd, _ = http_req("GET", "/api/v1/qi-ui-stress-validation/launch?page.size=10&page.sort=startTime,DESC", token=admin_tok)
    u_launches = (u_bd or {}).get("content") or []
    u_lid = u_launches[0]["id"]
    _, _, ui_bd, _ = http_req("GET", f"/api/v1/qi-ui-stress-validation/item?filter.eq.launchId={u_lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.size=5", token=admin_tok)
    u_iid = ui_bd["content"][0]["id"]
    u_ia = next((f"{a['key']}:{a['value']}" for r in ui_bd["content"] for a in (r.get("attributes") or []) if a.get("key") and not a["key"].startswith("pf.seed_")), None)

    ro_probes: Dict[str, Any] = {}
    def time_bff(proj: str, tok: str, qs: str, n: int = 5) -> Dict[str, Any]:
        ms_list = []
        errs = 0
        s5 = 0
        mode = None
        cov = None
        trunc = None
        for i in range(n + 1):
            st, _, bd, ms = http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=tok, raw_query=qs, timeout=25.0)
            if i == 0:
                cold = ms
                if st == 200 and isinstance(bd, dict):
                    mode = bd.get("executionMode")
                    cov = (bd.get("coverage") or {}).get("coveredLaunchCount")
                    trunc = (bd.get("coverage") or {}).get("truncationReasons")
                elif st != 200:
                    errs += 1
                    if st >= 500 or st == 0: s5 += 1
            else:
                if st == 200:
                    ms_list.append(ms)
                else:
                    errs += 1
                    if st >= 500 or st == 0: s5 += 1
        return {"coldMs": cold, "warm": summarize_latencies(ms_list), "mode": mode, "coveredLaunches": cov, "truncationReasons": trunc, "errors": errs, "http5xx": s5}

    ro_probes["failed_4x2000_pathD"] = time_bff("qi-ui-stress-validation", admin_tok, "status=FAILED&window=90d&windowExplicit=true&pageSize=50", 5)
    if u_ia:
        ro_probes["iattr_4x2000_pathD"] = time_bff("qi-ui-stress-validation", admin_tok, f"iattr={urllib.parse.quote(u_ia)}&window=90d&windowExplicit=true&pageSize=50", 5)
    ev_ms = []
    for _ in range(6):
        st, _, _, ms = http_req("GET", f"/portfolio/api/projects/qi-ui-stress-validation/items/{u_iid}/evidence?launchId={u_lid}&mode=search_preview", token=admin_tok)
        if st == 200: ev_ms.append(ms)
    ro_probes["preview_2000_case"] = summarize_latencies(ev_ms[1:])

    # 2. qi-fte-dense-poc Strategy A+ scaling across K = 1, 3, 5, 8, 10 dense launches (1,600 .. 16,000 cases)
    dproj = "qi-fte-dense-poc"
    ensure_anchor_filter(admin_tok, dproj)
    _, _, dl_bd, _ = http_req("GET", f"/api/v1/{dproj}/launch?page.size=20&page.sort=startTime,DESC&page.sort=id,DESC", token=admin_tok)
    dlaunches = [l for l in ((dl_bd or {}).get("content") or []) if not str(l.get("name") or "").startswith("soak-")]
    dlaunches.sort(key=lambda l: (-parse_rp_start_ms(l["startTime"]), -int(l["id"])))
    max_t = parse_rp_start_ms(dlaunches[0]["startTime"]) + 60_000
    d_lid0 = dlaunches[0]["id"]
    _, _, di_bd, _ = http_req("GET", f"/api/v1/{dproj}/item?filter.eq.launchId={d_lid0}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.in.status=FAILED&page.size=5", token=admin_tok)
    d_iid0 = di_bd["content"][0]["id"]

    mem_login, mem_tok = create_disposable_member(admin_tok, dproj)
    scaling: Dict[str, Any] = {}
    try:
        for k in (1, 3, 5, 8, 10):
            if k > len(dlaunches):
                continue
            from_t = parse_rp_start_ms(dlaunches[k - 1]["startTime"]) - 60_000
            est_items = sum(int(((l.get("statistics") or {}).get("executions") or {}).get("total") or 0) for l in dlaunches[:k])
            b_pg = read_pg_db_stats()
            p_failed = time_bff(dproj, mem_tok, f"status=FAILED&fromMs={from_t}&toMs={max_t}&pageSize=50", 5)
            p_scen = time_bff(dproj, mem_tok, f"scenarioName=settlement&fromMs={from_t}&toMs={max_t}&pageSize=50", 5)
            p_tcid = time_bff(dproj, mem_tok, f"testCaseId=SYS-IRS-0000&fromMs={from_t}&toMs={max_t}&pageSize=50", 5)
            # Measure single-call temp spill for 1-iattr and 2-iattr
            b_ia = read_pg_db_stats()
            p_ia1 = time_bff(dproj, mem_tok, f"iattr=component:margin-calc&fromMs={from_t}&toMs={max_t}&pageSize=50", 3)
            a_ia = read_pg_db_stats()
            ia1_temp_per_call = round(((a_ia["tempBytes"] - b_ia["tempBytes"]) / 1_048_576.0) / 4.0, 1) if (b_ia and a_ia) else None
            p_ia2 = time_bff(dproj, mem_tok, f"iattr=component:margin-calc&iattr=layer:api&fromMs={from_t}&toMs={max_t}&pageSize=50", 3)
            p_lattr_ia = time_bff(dproj, mem_tok, f"lattr=pf.stream:shared-system-test&iattr=component:margin-calc&fromMs={from_t}&toMs={max_t}&pageSize=50", 3)
            # Pagination P1 -> P2 -> P3
            p2_ms, p3_ms = [], []
            for _ in range(3):
                s1, _, b1, _ = http_req("GET", f"/portfolio/api/projects/{dproj}/executions/search", token=mem_tok, raw_query=f"status=FAILED&fromMs={from_t}&toMs={max_t}&pageSize=50", timeout=20.0)
                c1 = ((b1 or {}).get("pagination") or {}).get("nextCursor") if s1 == 200 and isinstance(b1, dict) else None
                if c1:
                    s2, _, b2, m2 = http_req("GET", f"/portfolio/api/projects/{dproj}/executions/search", token=mem_tok, raw_query=f"status=FAILED&fromMs={from_t}&toMs={max_t}&pageSize=50&cursor={urllib.parse.quote(c1)}", timeout=20.0)
                    if s2 == 200: p2_ms.append(m2)
                    c2 = ((b2 or {}).get("pagination") or {}).get("nextCursor") if s2 == 200 and isinstance(b2, dict) else None
                    if c2:
                        s3, _, _, m3 = http_req("GET", f"/portfolio/api/projects/{dproj}/executions/search", token=mem_tok, raw_query=f"status=FAILED&fromMs={from_t}&toMs={max_t}&pageSize=50&cursor={urllib.parse.quote(c2)}", timeout=20.0)
                        if s3 == 200: p3_ms.append(m3)

            scaling[f"{k}L_{est_items}items"] = {
                "launches": k,
                "estimatedItems": est_items,
                "status_FAILED": p_failed,
                "scenarioName": p_scen,
                "exact_testCaseId": p_tcid,
                "iattr_1": {**p_ia1, "avgTempSpillMbPerCall": ia1_temp_per_call},
                "iattr_2": p_ia2,
                "lattr_plus_iattr": p_lattr_ia,
                "pageFlipP2": summarize_latencies(p2_ms),
                "pageFlipP3": summarize_latencies(p3_ms),
            }
            print(
                f"[bench-dense {k:2d}L / {est_items:5d} items] FAILED_p95={p_failed['warm']['p95Ms']}ms "
                f"scen_p95={p_scen['warm']['p95Ms']}ms tcid_p95={p_tcid['warm']['p95Ms']}ms "
                f"iattr1_p95={p_ia1['warm']['p95Ms']}ms(5xx={p_ia1['http5xx']},temp={ia1_temp_per_call}MB/call) "
                f"lattr+ia_p95={p_lattr_ia['warm']['p95Ms']}ms(5xx={p_lattr_ia['http5xx']})",
                flush=True,
            )

        # Evidence preview latency on dense 1,600-case launch
        dev_ms = []
        for _ in range(11):
            st, _, _, ms = http_req("GET", f"/portfolio/api/projects/{dproj}/items/{d_iid0}/evidence?launchId={d_lid0}&mode=search_preview", token=mem_tok)
            if st == 200: dev_ms.append(ms)
        preview_dense = summarize_latencies(dev_ms[1:])
    finally:
        if mem_login:
            delete_disposable_user(admin_tok, mem_login)

    results.setdefault("partC_dense", {}).setdefault("scaling", {})[args.label] = {
        "executedAt": utc_now(),
        "apiCpu": args.api_cpu,
        "pgCpu": args.pg_cpu,
        "qiUiStressValidationReadOnly": ro_probes,
        "qiFteDensePocScaling": scaling,
        "qiFteDensePocEvidencePreview": preview_dense,
    }
    save_results(results)


def phase_pg_cancel(args: argparse.Namespace) -> None:
    """Measures residual PG SQL after mid-SQL TCP RST abort + 3 consecutive rapid cancellations."""
    results = load_results()
    _, admin_tok = get_env_admin_token()
    project = args.project
    assert_disposable(project)
    ensure_anchor_filter(admin_tok, project)
    _, w90_from, pinned_to, sample_iattr = discover_pinned_window(admin_tok, project)

    heavy_qs = f"lattr={urllib.parse.quote(args.lattr_token)}&iattr={urllib.parse.quote(sample_iattr)}&fromMs={w90_from}&toMs={pinned_to}&pageSize=100"
    st_b, _, bd_b, base_ms = http_req("GET", f"/portfolio/api/projects/{project}/executions/search", token=admin_tok, raw_query=heavy_qs, timeout=25.0)
    cov_b = ((bd_b or {}).get("coverage") or {}).get("coveredLaunchCount") if isinstance(bd_b, dict) else None
    est_b = ((bd_b or {}).get("coverage") or {}).get("estimatedCoveredItems") if isinstance(bd_b, dict) else None
    print(f"[pg-cancel {args.label}] baseline status={st_b} ms={base_ms} coveredL={cov_b} estItems={est_b}", flush=True)

    parsed = urllib.parse.urlparse(BASE_URL)
    host = parsed.hostname or "rp-2607.localhost"
    port = parsed.port or 80

    def send_and_rst(abort_delay_ms: float) -> Tuple[float, List[Dict[str, Any]], int, Optional[str], Optional[str]]:
        samples: List[Dict[str, Any]] = []
        stop = threading.Event()
        t0 = time.perf_counter()

        def poller() -> None:
            q = (
                "SELECT pid||'|'||COALESCE(wait_event_type,'CPU')||'|'||"
                "round(extract(epoch from (now()-query_start))*1000)::text "
                "FROM pg_stat_activity WHERE state='active' AND pid<>pg_backend_pid() "
                "AND query ILIKE '%test_item%' AND query ILIKE '%launches%';"
            )
            while not stop.is_set():
                tr = round((time.perf_counter() - t0) * 1000.0, 1)
                rc, so, _ = pg_sql(q, timeout=6.0)
                if rc == 0 and so.strip():
                    for ln in so.strip().splitlines():
                        ps = ln.split("|")
                        if len(ps) == 3:
                            samples.append({"tRelMs": tr, "pid": ps[0], "wait": ps[1], "pgMs": float(ps[2]) if ps[2].replace(".","",1).isdigit() else 0.0})
                time.sleep(0.08)

        pth = threading.Thread(target=poller, daemon=True)
        pth.start()
        time.sleep(0.05)

        sock = socket.create_connection((host, port), timeout=5.0)
        raw_http = (
            f"GET /portfolio/api/projects/{project}/executions/search?{heavy_qs} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Authorization: Bearer {admin_tok}\r\n"
            f"Accept: application/json\r\n"
            f"Connection: close\r\n\r\n"
        ).encode("utf-8")
        sock.sendall(raw_http)
        time.sleep(abort_delay_ms / 1000.0)
        disc_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\x01\x00\x00\x00\x00\x00\x00\x00")
        except Exception:
            pass
        sock.close()

        time.sleep(0.2)
        st_f, hdr_f, bd_f, _ = http_req(
            "GET", f"/portfolio/api/projects/{project}/executions/search", token=admin_tok,
            raw_query=f"status=FAILED&fromMs={w90_from}&toMs={pinned_to}&pageSize=25", timeout=15.0,
        )
        time.sleep(max(2.0, min(8.0, (base_ms / 1000.0) + 1.5)))
        stop.set()
        pth.join(timeout=3.0)
        return disc_ms, samples, st_f, ((bd_f or {}).get("error") if isinstance(bd_f, dict) else None), hdr_f.get("retry-after")

    # Wait briefly to start clean
    abort_delay = max(250.0, min(1000.0, base_ms * 0.35))
    spaced_trials = []
    for idx in range(1, 4):
        if idx > 1:
            time.sleep(args.hold_wait_sec)
        disc_ms, samples, st_f, err_f, ra_f = send_and_rst(abort_delay)
        before = [s for s in samples if s["tRelMs"] < disc_ms]
        after = [s for s in samples if s["tRelMs"] >= disc_ms]
        res_ms = round(max((s["tRelMs"] - disc_ms for s in after), default=0.0), 1)
        max_pg = round(max((s["pgMs"] for s in samples), default=0.0), 1)
        pids = len({s["pid"] for s in after})
        tr = {
            "trial": idx,
            "abortDelayMs": round(abort_delay, 1),
            "pgActiveBefore": len(before),
            "pgActiveAfter": len(after),
            "distinctPidsAfter": pids,
            "residualAfterDisconnectMs": res_ms,
            "maxPgElapsedMs": max_pg,
            "followupStatus": st_f,
            "followupError": err_f,
            "followupRetryAfter": ra_f,
        }
        spaced_trials.append(tr)
        print(f"  spaced trial {idx}: before={len(before)} after={len(after)} residual={res_ms}ms followup={st_f}/{err_f} RA={ra_f}", flush=True)

    # 3 consecutive rapid cancellations (0.5s apart) to prove DRAIN_HOLD prevents orphan stacking!
    time.sleep(args.hold_wait_sec)
    rapid_samples: List[int] = []
    rapid_stop = threading.Event()
    def rpoll() -> None:
        q = "SELECT count(*) FROM pg_stat_activity WHERE state='active' AND pid<>pg_backend_pid() AND query ILIKE '%test_item%' AND query ILIKE '%launches%';"
        while not rapid_stop.is_set():
            rc, so, _ = pg_sql(q, timeout=5.0)
            if rc == 0 and so.strip().isdigit():
                rapid_samples.append(int(so.strip()))
            time.sleep(0.08)
    rth = threading.Thread(target=rpoll, daemon=True)
    rth.start()
    rapid_statuses: List[Dict[str, Any]] = []
    for c_idx in range(1, 4):
        if c_idx == 1:
            # 1st acquires slot and RSTs mid-SQL
            sock = socket.create_connection((host, port), timeout=5.0)
            sock.sendall((
                f"GET /portfolio/api/projects/{project}/executions/search?{heavy_qs} HTTP/1.1\r\n"
                f"Host: {host}:{port}\r\nAuthorization: Bearer {admin_tok}\r\nConnection: close\r\n\r\n"
            ).encode("utf-8"))
            time.sleep(abort_delay / 1000.0)
            try:
                sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\x01\x00\x00\x00\x00\x00\x00\x00")
            except Exception:
                pass
            sock.close()
            rapid_statuses.append({"attempt": 1, "action": "rst_mid_sql", "abortDelayMs": round(abort_delay, 1)})
        else:
            time.sleep(0.25)
            st_c, hdr_c, bd_c, ms_c = http_req("GET", f"/portfolio/api/projects/{project}/executions/search", token=admin_tok, raw_query=heavy_qs, timeout=15.0)
            rapid_statuses.append({
                "attempt": c_idx,
                "status": st_c,
                "error": (bd_c or {}).get("error") if isinstance(bd_c, dict) else None,
                "retryAfter": hdr_c.get("retry-after"),
                "ms": ms_c,
            })
    time.sleep(max(2.0, (base_ms / 1000.0) + 1.0))
    rapid_stop.set()
    rth.join(timeout=3.0)

    _, pg_logs, _ = run_cmd(["kubectl", "logs", "reportportal-postgresql-0", "-n", "reportportal", "--since=3m"])
    pqcancel_hits = len(re.findall(r"canceling statement due to user request", pg_logs, re.I))

    max_res = max((t["residualAfterDisconnectMs"] for t in spaced_trials), default=0.0)
    peak_rapid = max(rapid_samples, default=0)
    out = {
        "executedAt": utc_now(),
        "project": project,
        "apiCpu": args.api_cpu,
        "pgCpu": args.pg_cpu,
        "baselineStatus": st_b,
        "baselineMs": base_ms,
        "coveredLaunches": cov_b,
        "estimatedCoveredItems": est_b,
        "spacedTrials": spaced_trials,
        "maxResidualMs": max_res,
        "consecutiveRapid3": {
            "attempts": rapid_statuses,
            "peakActivePgCrossLaunchSql": peak_rapid,
            "samples": len(rapid_samples),
            "rejectedOverlapWith429": all(a.get("status") == 429 for a in rapid_statuses[1:]),
        },
        "pgCancelLogHits": pqcancel_hits,
    }
    results.setdefault("partD_cancelAndRollout", {}).setdefault("pgCancel", {})[args.label] = out
    save_results(results)
    print(f"[pg-cancel {args.label}] maxResidual={max_res}ms rapidPeakPg={peak_rapid} pqcancel={pqcancel_hits}", flush=True)


def phase_rollout_probe(args: argparse.Namespace) -> None:
    """Probes continuous fresh + keep-alive HTTP requests across Helm rollout transition."""
    results = load_results()
    _, admin_tok = get_env_admin_token()
    parsed = urllib.parse.urlparse(BASE_URL)
    host = parsed.hostname or "rp-2607.localhost"
    port = parsed.port or 80

    stop = threading.Event()
    lock = threading.Lock()
    stats: Dict[str, Any] = {
        "healthz": {},
        "search_fresh": {},
        "search_keepalive": {},
        "overview_keepalive": {},
        "maxReadyPods": 0,
        "maxSearchEnabledReadyPods": 0,
        "podSamples": 0,
    }

    def bump(bucket: str, key: str) -> None:
        with lock:
            d = stats[bucket]
            d[key] = d.get(key, 0) + 1

    def fresh_worker() -> None:
        while not stop.is_set():
            st_h, _, _, _ = http_req("GET", "/portfolio/healthz", timeout=6.0)
            bump("healthz", str(st_h))
            st_s, _, _, _ = http_req(
                "GET", "/portfolio/api/projects/qi-fte-poc/executions/search",
                token=admin_tok, raw_query="window=14d&windowExplicit=true&pageSize=25", timeout=8.0,
            )
            bump("search_fresh", str(st_s))
            stop.wait(0.15)

    def keepalive_worker(bucket: str, path: str, auth: bool) -> None:
        conn = http.client.HTTPConnection(host, port, timeout=8)
        while not stop.is_set():
            hdrs = {"Accept": "application/json", "Connection": "keep-alive"}
            if auth:
                hdrs["Authorization"] = f"Bearer {admin_tok}"
            try:
                conn.request("GET", path, headers=hdrs)
                resp = conn.getresponse()
                resp.read()
                bump(bucket, str(resp.status))
            except Exception as e:
                bump(bucket, f"ERR:{type(e).__name__}")
                try:
                    conn.close()
                except Exception:
                    pass
                conn = http.client.HTTPConnection(host, port, timeout=8)
            stop.wait(0.15)
        try:
            conn.close()
        except Exception:
            pass

    def pod_watcher() -> None:
        while not stop.is_set():
            rc, so, _ = run_cmd([
                "kubectl", "get", "pods", "-n", "rp-portfolio",
                "-l", "app.kubernetes.io/name=rp-portfolio", "-o", "json",
            ], timeout=8.0)
            if rc == 0 and so.strip():
                items = json.loads(so).get("items", [])
                rdy = 0
                srch_rdy = 0
                for it in items:
                    deleting = bool(it.get("metadata", {}).get("deletionTimestamp"))
                    conds = (it.get("status") or {}).get("conditions") or []
                    is_ready = any(c.get("type") == "Ready" and c.get("status") == "True" for c in conds)
                    if is_ready and not deleting:
                        rdy += 1
                        envs = ((it.get("spec") or {}).get("containers") or [{}])[0].get("env") or []
                        se = any(e.get("name") == "ENABLE_CROSS_LAUNCH_SEARCH" and e.get("value") == "true" for e in envs)
                        if se:
                            srch_rdy += 1
                with lock:
                    stats["podSamples"] += 1
                    stats["maxReadyPods"] = max(stats["maxReadyPods"], rdy)
                    stats["maxSearchEnabledReadyPods"] = max(stats["maxSearchEnabledReadyPods"], srch_rdy)
            stop.wait(0.4)

    threads = [
        threading.Thread(target=fresh_worker, daemon=True),
        threading.Thread(target=keepalive_worker, args=("search_keepalive", "/portfolio/api/projects/qi-fte-poc/executions/search?window=14d&windowExplicit=true&pageSize=25", True), daemon=True),
        threading.Thread(target=keepalive_worker, args=("overview_keepalive", "/portfolio/healthz", False), daemon=True),
        threading.Thread(target=pod_watcher, daemon=True),
    ]
    for th in threads:
        th.start()
    time.sleep(1.5)  # establish warm keep-alive sockets before helm upgrade

    target_enabled = (args.target_enabled == "true")
    allowed = "qi-fte-poc,qi-ui-stress-validation,clearing,nick_personal,qi-fte-dense-poc"
    anchors = "qi-fte-poc,qi-fte-dense-poc"
    extra = [f"podAnnotations.rolloutNonce={secrets.token_hex(3)}"] if args.force_rollout else None
    t0 = time.perf_counter()
    rc_h, helm_s, helm_err = helm_set_search(
        image_tag=args.image_tag,
        enabled=target_enabled,
        max_launches=args.max_launches,
        allowed_projects=allowed,
        expected_anchors=anchors,
        heavy_hold_ms=args.heavy_hold_ms,
        extra_sets=extra,
    )
    # Immediate post-helm verification probe
    st_post, _, bd_post, post_ms = http_req(
        "GET", "/portfolio/api/projects/qi-fte-poc/executions/search",
        token=admin_tok, raw_query="window=14d&windowExplicit=true&pageSize=25", timeout=8.0,
    )
    total_s = round(time.perf_counter() - t0, 2)
    time.sleep(2.0)
    stop.set()
    for th in threads:
        th.join(timeout=10.0)

    out = {
        "executedAt": utc_now(),
        "label": args.label,
        "imageTag": args.image_tag,
        "targetEnabled": target_enabled,
        "helmRc": rc_h,
        "helmWaitSec": helm_s,
        "verifiedTotalSec": total_s,
        "helmErr": helm_err if rc_h != 0 else None,
        "immediatePostStatus": st_post,
        "immediatePostError": (bd_post or {}).get("error") if isinstance(bd_post, dict) else None,
        "immediatePostMs": post_ms,
        "probeCounts": stats,
    }
    results.setdefault("partD_cancelAndRollout", {}).setdefault("rolloutProbes", {})[args.label] = out
    save_results(results)
    print(f"[rollout {args.label}] rc={rc_h} helm={helm_s}s post={st_post}({post_ms}ms) counts={stats}", flush=True)


def phase_verify_clean(args: argparse.Namespace) -> None:
    results = load_results()
    _, admin_tok = get_env_admin_token()
    c1 = cleanup_soak_launches(admin_tok, "qi-fte-poc")
    c2 = {"deletedCount": 0, "failedCount": 0}
    st_dp, _, _, _ = http_req("GET", "/api/v1/project/qi-fte-dense-poc", token=admin_tok)
    has_dense = (st_dp == 200)
    if has_dense:
        c2 = cleanup_soak_launches(admin_tok, "qi-fte-dense-poc")

    # Remove any leftover qa_s21_* users
    st_u, _, bd_u, _ = http_req("GET", "/api/users/all?filter.cnt.user=qa_s21_&page.size=50", token=admin_tok)
    leftover = [u.get("userId") for u in ((bd_u or {}).get("content") or []) if str(u.get("userId") or "").startswith("qa_s21_")] if st_u == 200 else []
    for lu in leftover:
        delete_disposable_user(admin_tok, lu)

    snap = snapshot_projects(admin_tok, include_dense=has_dense)
    expected = {
        "clearing": (58, 3, 1),
        "risk": (49, 0, 0),
        "trading": (57, 1, 0),
        "nick_personal": (14, 0, 0),
        "qi-ui-stress-validation": (4, 0, 0),
        "qi-fte-poc": (540, 1, 1),
    }
    if has_dense:
        expected["qi-fte-dense-poc"] = (10, 0, 1)

    checks = {}
    for p, (exp_def, exp_dbg, exp_flt) in expected.items():
        pr = snap["projects"][p]
        ok = (pr["defaultLaunchTotal"] == exp_def and pr["debugLaunchTotal"] == exp_dbg and pr["filterCount"] == exp_flt)
        if p == "clearing":
            flts = pr["filters"]
            ok = ok and len(flts) == 1 and flts[0]["id"] == 9 and flts[0]["name"] == "filter1"
        if p == "qi-fte-poc":
            flts = pr["filters"]
            ok = ok and len(flts) == 1 and flts[0]["name"] == ANCHOR_FILTER_NAME
        if p == "qi-fte-dense-poc":
            flts = pr["filters"]
            ok = ok and len(flts) == 1 and flts[0]["name"] == ANCHOR_FILTER_NAME
        checks[p] = {"ok": ok, "default": pr["defaultLaunchTotal"], "debug": pr["debugLaunchTotal"], "filters": pr["filterCount"]}

    cgs = snapshot_all_cgroups()
    out = {
        "executedAt": utc_now(),
        "soakCleanup": {"qi-fte-poc": c1, "qi-fte-dense-poc": c2},
        "leftoverUsersCleaned": leftover,
        "checks": checks,
        "allClean": all(c["ok"] for c in checks.values()),
        "currentCgroupLimits": {k: cgs[k].get("limitCores") for k in ("api", "pg", "bff")},
        "snapshot": snap,
    }
    results["verifyClean"] = out
    save_results(results)
    print(json.dumps(out["checks"], indent=2), flush=True)
    print(f"allClean={out['allClean']} limits={out['currentCgroupLimits']}", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser(description="Stage 2.1 Performance & Hardening Benchmark Harness (Env-Only Creds)")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_sc = sub.add_parser("scale")
    p_sc.add_argument("--api-cpu", required=True)
    p_sc.add_argument("--pg-cpu", required=True)

    p_sk = sub.add_parser("soak")
    p_sk.add_argument("--label", required=True)
    p_sk.add_argument("--project", default="qi-fte-poc")
    p_sk.add_argument("--api-cpu", required=True)
    p_sk.add_argument("--pg-cpu", required=True)
    p_sk.add_argument("--max-launches", type=int, default=50)
    p_sk.add_argument("--heavy-hold-ms", type=int, default=8000)
    p_sk.add_argument("--image-tag", default="0.6.0-rc2")
    p_sk.add_argument("--arm-sec", type=float, default=40.0)
    p_sk.add_argument("--warmup-sec", type=float, default=0.0)
    p_sk.add_argument("--mode", choices=["saturation", "fixed"], default="saturation")
    p_sk.add_argument("--target-lps", type=float, default=40.0)
    p_sk.add_argument("--scenario-token", default="margin")
    p_sk.add_argument("--lattr-token", default="pf.env:sit")
    p_sk.add_argument("--scale", action="store_true")
    p_sk.add_argument("--set-helm", action="store_true")
    p_sk.add_argument("--include-dense-allowlist", action="store_true")

    p_sd = sub.add_parser("seed-dense")
    p_sd.add_argument("--launches", type=int, default=10)
    p_sd.add_argument("--cases-per-launch", type=int, default=1600)
    p_sd.add_argument("--force", action="store_true")

    p_bd = sub.add_parser("bench-dense")
    p_bd.add_argument("--label", required=True)
    p_bd.add_argument("--api-cpu", required=True)
    p_bd.add_argument("--pg-cpu", required=True)

    p_pc = sub.add_parser("pg-cancel")
    p_pc.add_argument("--label", required=True)
    p_pc.add_argument("--project", default="qi-fte-poc")
    p_pc.add_argument("--api-cpu", required=True)
    p_pc.add_argument("--pg-cpu", required=True)
    p_pc.add_argument("--lattr-token", default="pf.env:sit")
    p_pc.add_argument("--hold-wait-sec", type=float, default=8.5)

    p_rp = sub.add_parser("rollout-probe")
    p_rp.add_argument("--label", required=True)
    p_rp.add_argument("--image-tag", default="0.6.0-rc2")
    p_rp.add_argument("--target-enabled", choices=["true", "false"], required=True)
    p_rp.add_argument("--max-launches", type=int, default=50)
    p_rp.add_argument("--heavy-hold-ms", type=int, default=8000)
    p_rp.add_argument("--force-rollout", action="store_true")

    sub.add_parser("verify-clean")

    args = ap.parse_args()
    if args.cmd == "scale":
        print(json.dumps(scale_cluster_cpus(args.api_cpu, args.pg_cpu), indent=2))
    elif args.cmd == "soak":
        phase_soak_point(args)
    elif args.cmd == "seed-dense":
        phase_seed_dense(args)
    elif args.cmd == "bench-dense":
        phase_bench_dense(args)
    elif args.cmd == "pg-cancel":
        phase_pg_cancel(args)
    elif args.cmd == "rollout-probe":
        phase_rollout_probe(args)
    elif args.cmd == "verify-clean":
        phase_verify_clean(args)
    return 0


if __name__ == "__main__":
    sys.exit(main())
