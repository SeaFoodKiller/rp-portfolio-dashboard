#!/usr/bin/env python3
"""
Independent Stage 2.1 Final Release-Gate Verification Harness — rp-portfolio:0.6.0-rc3.

STRICT SECURITY & ISOLATION GUARANTEES:
- ZERO hardcoded credentials, passwords, API keys, or tokens.
  Reads RP_USER, RP_PASS, RP_OAUTH_CLIENT_ID, RP_OAUTH_CLIENT_SECRET from runtime env only.
- NEVER prints, logs, or writes passwords, Bearer tokens, JWTs, Basic headers, or raw query
  strings into stdout, stderr, or JSON evidence files.
- ALWAYS bypasses HTTP/HTTPS system proxies (urllib ProxyHandler({})).
- NEVER mutates active projects (clearing, risk, trading, nick_personal,
  qi-ui-stress-validation) or clearing Saved Filter id=9.
- Confines all synthetic writes strictly to disposable projects qi-fte-poc and
  qi-fte-dense-poc, and performs complete verified teardown in --phase cleanup.
"""

from __future__ import annotations

import argparse
import base64
import concurrent.futures
import datetime as dt
import hashlib
import http.client
import json
import math
import os
import random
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

EVIDENCE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(EVIDENCE_DIR))
import run_staging_qa as base_qa  # reuses low-level sanitized HTTP/OAuth/oracle helpers

RESULTS_PATH = EVIDENCE_DIR / "staging-results-rc3.json"
DENSE_PROJECT = "qi-fte-dense-poc"
ALLOWED_MUTATION_PROJECTS = (base_qa.DISPOSABLE_PROJECT, DENSE_PROJECT)
VALUES_REV18 = "/Users/nick/.gemini/antigravity/brain/fa44b027-db25-4b58-a605-1d10b5aaeb4a/scratch/helm-rev18-values.yaml"
MANIFEST_PATH = Path("output/find-test-executions-v3/stage2/RC3_TRACEABILITY_MANIFEST.json")


def load_rc3() -> Dict[str, Any]:
    if RESULTS_PATH.exists():
        return json.loads(RESULTS_PATH.read_text(encoding="utf-8"))
    return {
        "schema": "qi-fte-v3-stage2.1-qa-results-rc3/1.0",
        "createdAt": base_qa.utc_now(),
        "updatedAt": base_qa.utc_now(),
        "sanitizationNote": "Zero passwords, Bearer tokens, JWTs, Basic headers, or raw query strings stored.",
        "phases": {},
    }


def save_rc3(doc: Dict[str, Any]) -> None:
    doc["updatedAt"] = base_qa.utc_now()
    tmp = RESULTS_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, RESULTS_PATH)


def assert_allowed_mutation(project: str) -> None:
    if project not in ALLOWED_MUTATION_PROJECTS:
        raise RuntimeError(f"SAFETY ABORT: Mutation forbidden on protected project '{project}'!")


def cleanup_soak_in(token: str, project: str) -> Dict[str, Any]:
    assert_allowed_mutation(project)
    deleted, failed = 0, 0
    while True:
        st, _, bd, _ = base_qa.http_req(
            "GET", f"/api/v1/{project}/launch?filter.cnt.name=soak-&page.page=1&page.size=100", token=token
        )
        if st != 200 or not isinstance(bd, dict):
            break
        hits = [l for l in bd.get("content", []) if str(l.get("name") or "").startswith("soak-")]
        if not hits:
            break
        ids = []
        for l in hits:
            lid = int(l["id"])
            if l.get("status") == "IN_PROGRESS":
                end_iso = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
                base_qa.http_req("PUT", f"/api/v1/{project}/launch/{lid}/stop", token=token, body={"endTime": end_iso})
            ids.append(lid)
        dst, _, _, _ = base_qa.http_req("DELETE", f"/api/v1/{project}/launch", token=token, body={"ids": ids})
        if dst in (200, 204):
            deleted += len(ids)
        else:
            for lid in ids:
                sd, _, _, _ = base_qa.http_req("DELETE", f"/api/v1/{project}/launch/{lid}", token=token)
                if sd in (200, 204):
                    deleted += 1
                else:
                    failed += 1
            if failed:
                break
        time.sleep(0.15)
    return {"deletedCount": deleted, "failedCount": failed}


def create_user_for_project(admin_tok: str, login: str, password: str, project: str, role: str = "MEMBER") -> Tuple[int, Any]:
    assert_allowed_mutation(project)
    clean_local = re.sub(r"[^a-zA-Z0-9]", "", login)
    payload = {
        "login": login,
        "password": password,
        "fullName": f"QA S21 {clean_local}",
        "email": f"{clean_local}@example.com",
        "accountRole": "USER",
        "projectRole": role,
        "defaultProject": project,
    }
    return base_qa.http_req("POST", "/api/users", token=admin_tok, body=payload)


# ---------------------------------------------------------------------------
# Cgroup v2 CPU.stat telemetry (reportportal-api, reportportal-postgresql-0, rp-portfolio)
# ---------------------------------------------------------------------------
def get_pod_by_prefix(ns: str, prefix: str) -> Optional[str]:
    rc, out, _ = base_qa.run_cmd(
        ["kubectl", "get", "pods", "-n", ns, "--no-headers", "-o", "custom-columns=:metadata.name,:status.phase"]
    )
    if rc != 0:
        return None
    for ln in out.splitlines():
        parts = ln.split()
        if len(parts) >= 2 and parts[0].startswith(prefix) and parts[1] == "Running":
            return parts[0]
    return None


def read_cgroup_cpu_stat(ns: str, pod: str) -> Optional[Dict[str, int]]:
    rc, out, _ = base_qa.run_cmd(["kubectl", "exec", "-n", ns, pod, "--", "cat", "/sys/fs/cgroup/cpu.stat"], timeout=10.0)
    if rc != 0:
        return None
    res: Dict[str, int] = {}
    for ln in out.splitlines():
        p = ln.split()
        if len(p) == 2 and p[1].isdigit():
            res[p[0]] = int(p[1])
    return res


def snapshot_cluster_cgroup() -> Dict[str, Any]:
    targets = [
        ("reportportalApi", "reportportal", "reportportal-api-"),
        ("reportportalPostgresql", "reportportal", "reportportal-postgresql-0"),
        ("rpPortfolio", "rp-portfolio", "rp-portfolio-"),
    ]
    out: Dict[str, Any] = {"ts": time.perf_counter(), "pods": {}}
    for key, ns, pref in targets:
        pod = get_pod_by_prefix(ns, pref)
        if pod:
            st = read_cgroup_cpu_stat(ns, pod)
            out["pods"][key] = {"pod": pod, "stat": st}
    return out


def diff_cluster_cgroup(before: Dict[str, Any], after: Dict[str, Any]) -> Dict[str, Any]:
    wall_s = max(0.001, after["ts"] - before["ts"])
    out: Dict[str, Any] = {"wallSec": round(wall_s, 2)}
    for key in ("reportportalApi", "reportportalPostgresql", "rpPortfolio"):
        b = (before.get("pods") or {}).get(key, {})
        a = (after.get("pods") or {}).get(key, {})
        bs, as_ = b.get("stat"), a.get("stat")
        if bs and as_ and b.get("pod") == a.get("pod"):
            du = max(0, as_.get("usage_usec", 0) - bs.get("usage_usec", 0))
            dp = max(0, as_.get("nr_periods", 0) - bs.get("nr_periods", 0))
            dt_ = max(0, as_.get("nr_throttled", 0) - bs.get("nr_throttled", 0))
            dtu = max(0, as_.get("throttled_usec", 0) - bs.get("throttled_usec", 0))
            out[key] = {
                "pod": a.get("pod"),
                "coresUsed": round((du / 1_000_000.0) / wall_s, 3),
                "throttledPeriodsPct": round((dt_ / dp) * 100.0, 2) if dp > 0 else 0.0,
                "throttledMs": round(dtu / 1000.0, 1),
                "nrPeriods": dp,
                "nrThrottled": dt_,
            }
        else:
            out[key] = None
    return out


def snapshot_all_projects(token: str) -> Dict[str, Any]:
    snap = base_qa.snapshot_projects(token)
    # Also snapshot qi-fte-dense-poc if present
    st_p, _, bd_p, _ = base_qa.http_req("GET", f"/api/v1/project/{DENSE_PROJECT}", token=token)
    if st_p == 200 and isinstance(bd_p, dict):
        st_d, _, bd_d, _ = base_qa.http_req("GET", f"/api/v1/{DENSE_PROJECT}/launch?page.page=1&page.size=1", token=token)
        st_f, _, bd_f, _ = base_qa.http_req("GET", f"/api/v1/{DENSE_PROJECT}/filter?page.page=1&page.size=20", token=token)
        snap["projects"][DENSE_PROJECT] = {
            "projectId": bd_p.get("projectId"),
            "defaultLaunchTotal": ((bd_d or {}).get("page") or {}).get("totalElements") if st_d == 200 and isinstance(bd_d, dict) else None,
            "filterCount": len((bd_f or {}).get("content") or []) if st_f == 200 and isinstance(bd_f, dict) else None,
        }
    else:
        snap["projects"][DENSE_PROJECT] = {"exists": False, "status": st_p}
    return snap


# ---------------------------------------------------------------------------
# Phase 1: traceability + pre-run snapshot
# ---------------------------------------------------------------------------
def phase_traceability() -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    # Verify all 44 buildInputFileDigests independently
    mismatched_files = []
    missing_files = []
    checked = 0
    for rel, meta in manifest.get("buildInputFileDigests", {}).items():
        fp = Path(rel)
        if not fp.exists():
            missing_files.append(rel)
            continue
        checked += 1
        actual_sha = hashlib.sha256(fp.read_bytes()).hexdigest()
        if actual_sha != meta.get("sha256"):
            mismatched_files.append({"file": rel, "expected": meta.get("sha256"), "actual": actual_sha})

    # Verify Helm defaultOffTemplateSha256 + maxEstimatedItems=100 guard
    rc_t, tpl_out, _ = base_qa.run_cmd(["helm", "template", "rp-portfolio", "deploy/helm/rp-portfolio"])
    tpl_sha = hashlib.sha256(tpl_out.encode("utf-8")).hexdigest() if rc_t == 0 else None
    rc_m100, _, err_m100 = base_qa.run_cmd([
        "helm", "template", "rp-portfolio", "deploy/helm/rp-portfolio",
        "--set", "search.enabled=true", "--set", "search.maxEstimatedItems=100",
    ])

    # Verify live pod imageID matches manifest dockerImageConfigSha256
    rc_pod, pod_img, _ = base_qa.run_cmd([
        "kubectl", "get", "pod", "-n", "rp-portfolio",
        "-o", "jsonpath={.items[0].metadata.name}|{.items[0].status.containerStatuses[0].imageID}|{.items[0].status.containerStatuses[0].restartCount}",
    ])
    p_parts = pod_img.strip().split("|")
    live_pod = p_parts[0] if len(p_parts) > 0 else None
    live_digest = p_parts[1] if len(p_parts) > 1 else None
    expected_digest = manifest["containerImage"]["dockerImageConfigSha256"]

    # Check live RP pod limits & restarts
    _, rp_out, _ = base_qa.run_cmd([
        "kubectl", "get", "pods", "-n", "reportportal",
        "-o", "jsonpath={range .items[*]}{.metadata.name}|{.status.containerStatuses[0].restartCount}|{.spec.containers[0].resources.limits.cpu}|{.spec.containers[0].resources.limits.memory}{\"\\n\"}{end}",
    ])
    rp_pods = {}
    for ln in rp_out.splitlines():
        ps = ln.split("|")
        if len(ps) >= 4 and any(k in ps[0] for k in ("reportportal-api-", "reportportal-postgresql-0", "reportportal-uat-")):
            rp_pods[ps[0]] = {"restarts": int(ps[1]), "cpuLimit": ps[2], "memLimit": ps[3]}

    return {
        "executedAt": base_qa.utc_now(),
        "manifestCheckedFiles": checked,
        "manifestMissingFiles": missing_files,
        "manifestMismatchedFiles": mismatched_files,
        "defaultOffTemplateShaMatches": (tpl_sha == manifest["helmConfiguration"]["defaultOffTemplateSha256"]),
        "maxEstimatedItems100GuardExit": rc_m100,
        "livePod": live_pod,
        "liveImageDigest": live_digest,
        "expectedImageDigest": expected_digest,
        "liveImageMatchesManifest": (live_digest == expected_digest),
        "rpPodsBaseline": rp_pods,
        "preRunSnapshot": snapshot_all_projects(admin_tok),
        "pass": (
            len(missing_files) == 0
            and len(mismatched_files) == 0
            and tpl_sha == manifest["helmConfiguration"]["defaultOffTemplateSha256"]
            and rc_m100 != 0
            and live_digest == expected_digest
        ),
    }


# ---------------------------------------------------------------------------
# Shared Soak Engine (supports saturated 2-worker OR fixed-rate leaves/s + cgroup CPU)
# ---------------------------------------------------------------------------
def discover_project_search_fixtures(token: str, project: str) -> Dict[str, Any]:
    _, _, l_bd, _ = base_qa.http_req(
        "GET", f"/api/v1/{project}/launch?filter.eq.status=FAILED&page.page=1&page.size=25&page.sort=startTime,DESC", token=token
    )
    launches = (l_bd or {}).get("content", []) if isinstance(l_bd, dict) else []
    latest_ms = base_qa.parse_rp_start_ms(launches[0]["startTime"]) + 3_600_000
    lid = launches[0]["id"]
    env_vals: List[str] = []
    and_lattr = None
    for lr in launches:
        for a in (lr.get("attributes") or []):
            k, v = a.get("key"), a.get("value")
            if k == "pf.env" and v and v not in env_vals:
                env_vals.append(v)
            elif k and k != "pf.env" and not k.startswith("pf.seed_") and v and not and_lattr:
                and_lattr = f"{k}:{v}"
    _, _, i_bd, _ = base_qa.http_req(
        "GET", f"/api/v1/{project}/item?filter.eq.launchId={lid}&filter.eq.hasStats=true&filter.eq.hasChildren=false&page.page=1&page.size=50",
        token=token,
    )
    iattrs: List[str] = []
    sample_tcid = None
    sample_iid = None
    for ir in (i_bd or {}).get("content", []) if isinstance(i_bd, dict) else []:
        if sample_iid is None:
            sample_iid = ir.get("id")
        if sample_tcid is None and ir.get("testCaseId"):
            sample_tcid = ir.get("testCaseId")
        for a in (ir.get("attributes") or []):
            k, v = a.get("key"), a.get("value")
            if k and v and not k.startswith(("pf.seed_", "seed_")) and "," not in v:
                if not any(x.startswith(k + ":") for x in iattrs):
                    iattrs.append(f"{k}:{v}")
    return {
        "latestMs": latest_ms,
        "from80dMs": latest_ms - 80 * 86_400_000,
        "from14dMs": latest_ms - 14 * 86_400_000,
        "latestLaunchId": lid,
        "sampleItemId": sample_iid,
        "sampleTestCaseId": sample_tcid or "TC-COL-FB",
        "envVals": env_vals or ["sit"],
        "andLattr": and_lattr,
        "iattrs": iattrs or ["component:margin-calc", "layer:api"],
    }


def run_soak_arm_rc3(
    project: str,
    arm_name: str,
    with_search: bool,
    duration_s: float,
    ingest_tok: str,
    search_tok: str,
    fix: Dict[str, Any],
    run_tag: str,
    fixed_leaves_per_sec: Optional[float] = None,
    include_second_user: bool = True,
) -> Dict[str, Any]:
    assert_allowed_mutation(project)
    stop_evt = threading.Event()
    lock = threading.Lock()
    launch_records: List[Dict[str, Any]] = []
    w_stats = {
        "launchStartOk": 0, "itemStartOk": 0, "itemFinishOk": 0, "logOk": 0, "launchFinishOk": 0,
        "writeErrors": 0, "write5xx": 0, "ackedLeafItems": 0, "writeLatMs": [],
    }
    s_stats = {
        "totalRequests": 0, "http200": 0, "http429": 0, "http5xx": 0, "otherErr": 0,
        "latenciesMs": [], "complexLatMs": [], "evidence200": 0, "evidenceErr": 0,
        "complex200": 0, "general200": 0, "maxCoveredLaunches": 0, "maxEstimatedCoveredItems": 0,
    }
    u2_stats = {"total": 0, "http200": 0, "http429": 0, "http5xx": 0}
    pg_peak = {"maxCrossLaunchSearch": 0, "maxAnyTestItemSelect": 0, "samples": 0}

    # Shared token-bucket pacing for fixed-rate CI ingestion (when fixed_leaves_per_sec is set)
    pace_state = {"next_leaf_t": 0.0}
    pace_lock = threading.Lock()
    leaf_interval = (1.0 / fixed_leaves_per_sec) if (fixed_leaves_per_sec and fixed_leaves_per_sec > 0) else 0.0

    def iso_now() -> str:
        return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

    def wait_for_leaf_slot() -> None:
        if leaf_interval <= 0:
            return
        with pace_lock:
            now = time.perf_counter()
            if pace_state["next_leaf_t"] == 0.0:
                pace_state["next_leaf_t"] = now
            target = pace_state["next_leaf_t"]
            pace_state["next_leaf_t"] = max(now, target) + leaf_interval
        delay = target - time.perf_counter()
        if delay > 0.001:
            stop_evt.wait(delay)

    def ingest_worker(wid: int) -> None:
        seq = 0
        while not stop_evt.is_set():
            seq += 1
            lname = f"soak-rc3-{run_tag}-{arm_name}-w{wid}-{seq}"
            st_l, _, bd_l, ms_l = base_qa.http_req(
                "POST", f"/api/v1/{project}/launch", token=ingest_tok,
                body={
                    "name": lname, "startTime": iso_now(), "mode": "DEFAULT",
                    "attributes": [
                        {"key": "pf.env", "value": "sit"},
                        {"key": "pf.stream", "value": "soak-probe"},
                        {"value": "soak-bare"},
                    ],
                }, timeout=15.0,
            )
            if st_l not in (200, 201) or not isinstance(bd_l, dict) or not bd_l.get("id"):
                with lock:
                    w_stats["writeErrors"] += 1
                    if st_l >= 500: w_stats["write5xx"] += 1
                continue
            luuid = bd_l["id"]
            with lock:
                w_stats["launchStartOk"] += 1
                w_stats["writeLatMs"].append(ms_l)
            acked_here = 0
            for i in range(25):
                if stop_evt.is_set() and i >= 1:
                    break
                wait_for_leaf_slot()
                if stop_evt.is_set() and i >= 1:
                    break
                st_i, _, bd_i, ms_i = base_qa.http_req(
                    "POST", f"/api/v1/{project}/item", token=ingest_tok,
                    body={
                        "name": f"soak_rc3_case_{seq}_{i}", "startTime": iso_now(),
                        "type": "STEP", "launchUuid": luuid, "hasStats": True,
                        "attributes": [
                            {"key": "component", "value": "soak-engine"},
                            {"key": "layer", "value": "api"},
                            {"value": "soak-tag"},
                        ],
                    }, timeout=15.0,
                )
                if st_i not in (200, 201) or not isinstance(bd_i, dict) or not bd_i.get("id"):
                    with lock:
                        w_stats["writeErrors"] += 1
                        if st_i >= 500: w_stats["write5xx"] += 1
                    continue
                iuuid = bd_i["id"]
                with lock:
                    w_stats["itemStartOk"] += 1
                    w_stats["writeLatMs"].append(ms_i)
                is_fail = (i % 10 == 0)
                if is_fail:
                    st_lg, _, _, ms_lg = base_qa.http_req(
                        "POST", f"/api/v1/{project}/log", token=ingest_tok,
                        body={"launchUuid": luuid, "itemUuid": iuuid, "time": iso_now(), "message": "Soak failure assertion", "level": "ERROR"},
                        timeout=15.0,
                    )
                    if st_lg in (200, 201):
                        with lock:
                            w_stats["logOk"] += 1
                            w_stats["writeLatMs"].append(ms_lg)
                st_fi, _, _, ms_fi = base_qa.http_req(
                    "PUT", f"/api/v1/{project}/item/{iuuid}", token=ingest_tok,
                    body={"endTime": iso_now(), "status": "FAILED" if is_fail else "PASSED", "launchUuid": luuid},
                    timeout=15.0,
                )
                if st_fi in (200, 201):
                    acked_here += 1
                    with lock:
                        w_stats["itemFinishOk"] += 1
                        w_stats["ackedLeafItems"] += 1
                        w_stats["writeLatMs"].append(ms_fi)
                else:
                    with lock:
                        w_stats["writeErrors"] += 1
                        if st_fi >= 500: w_stats["write5xx"] += 1
            st_fl, _, _, ms_fl = base_qa.http_req(
                "PUT", f"/api/v1/{project}/launch/{luuid}/finish", token=ingest_tok,
                body={"endTime": iso_now()}, timeout=15.0,
            )
            with lock:
                if st_fl in (200, 201):
                    w_stats["launchFinishOk"] += 1
                    w_stats["writeLatMs"].append(ms_fl)
                else:
                    w_stats["writeErrors"] += 1
                launch_records.append({"uuid": luuid, "ackedLeaves": acked_here})

    env0 = fix["envVals"][0]
    ia0 = fix["iattrs"][0]
    tc0 = fix["sampleTestCaseId"]
    f80, f14, t_end = fix["from80dMs"], fix["from14dMs"], fix["latestMs"]

    def search_worker() -> None:
        # Exact apples-to-apples mix w/ rc1 Run 2 & rc2!
        schedule = [
            ("gen", f"status=FAILED&fromMs={f14}&toMs={t_end}&pageSize=50"),
            ("page", None),
            ("gen", f"scenarioName=margin&fromMs={f80}&toMs={t_end}&pageSize=50"),
            ("page", None),
            ("tc", f"testCaseId={urllib.parse.quote(tc0)}&fromMs={f80}&toMs={t_end}&pageSize=50"),
            ("gen", f"lattr=pf.env:{urllib.parse.quote(env0)}&scenarioName=margin&fromMs={f80}&toMs={t_end}&pageSize=50"),
            ("complex", f"lattr=pf.env:{urllib.parse.quote(env0)}&iattr={urllib.parse.quote(ia0)}&fromMs={f80}&toMs={t_end}&pageSize=50"),
            ("ev", None),
            ("pathd", f"status=FAILED&fromMs={f80}&toMs={t_end}&pageSize=50&fallbackMode=bounded_path_d"),
            ("gen", f"status=FAILED&fromMs={f80}&toMs={t_end}&pageSize=50"),
        ]
        idx = 0
        last_cur, last_qs, last_hit = None, None, None
        while not stop_evt.is_set():
            kind, qtmpl = schedule[idx % len(schedule)]
            idx += 1
            if kind == "ev" and last_hit:
                ste, _, _, _ = base_qa.http_req(
                    "GET", f"/portfolio/api/projects/{project}/items/{last_hit[1]}/evidence?launchId={last_hit[0]}&mode=search_preview",
                    token=search_tok, timeout=15.0,
                )
                with lock:
                    if ste == 200: s_stats["evidence200"] += 1
                    else: s_stats["evidenceErr"] += 1
                if stop_evt.wait(1.0): break
                continue
            elif kind == "page" and last_cur and last_qs:
                qs = f"{last_qs}&cursor={urllib.parse.quote(last_cur)}"
            else:
                qs = qtmpl or schedule[0][1]
                last_qs = qs
                last_cur = None
            st, _, bd, ms = base_qa.http_req(
                "GET", f"/portfolio/api/projects/{project}/executions/search",
                token=search_tok, raw_query=qs, timeout=20.0,
            )
            with lock:
                s_stats["totalRequests"] += 1
                if st == 200:
                    s_stats["http200"] += 1
                    s_stats["latenciesMs"].append(ms)
                    cov = (bd or {}).get("coverage") or {}
                    s_stats["maxCoveredLaunches"] = max(s_stats["maxCoveredLaunches"], int(cov.get("coveredLaunchCount") or 0))
                    s_stats["maxEstimatedCoveredItems"] = max(s_stats["maxEstimatedCoveredItems"], int(cov.get("estimatedCoveredItems") or 0))
                    if kind == "complex":
                        s_stats["complex200"] += 1
                        s_stats["complexLatMs"].append(ms)
                    else:
                        s_stats["general200"] += 1
                elif st == 429: s_stats["http429"] += 1
                elif st >= 500: s_stats["http5xx"] += 1
                else: s_stats["otherErr"] += 1
            if st == 200 and isinstance(bd, dict):
                pag = bd.get("pagination") or {}
                last_cur = pag.get("nextCursor") if pag.get("hasNext") else None
                its = bd.get("items") or []
                if its: last_hit = (int(its[0]["launchId"]), int(its[0]["itemId"]))
            if stop_evt.wait(max(0.5, 1.5 - (ms / 1000.0))):
                break

    def second_user_worker() -> None:
        if stop_evt.wait(6.0): return
        while not stop_evt.is_set():
            st, _, _, _ = base_qa.http_req(
                "GET", f"/portfolio/api/projects/{project}/executions/search",
                token=search_tok, raw_query=f"scenarioName=margin&fromMs={f80}&toMs={t_end}&pageSize=50", timeout=20.0,
            )
            with lock:
                u2_stats["total"] += 1
                if st == 200: u2_stats["http200"] += 1
                elif st == 429: u2_stats["http429"] += 1
                elif st >= 500: u2_stats["http5xx"] += 1
            if stop_evt.wait(12.0): break

    def pg_poll() -> None:
        sql = (
            "SELECT "
            "count(*) FILTER (WHERE backend_type='client backend' AND query ILIKE '%SELECT%' AND query ILIKE '%has_stats%' AND query ILIKE '%test_item%') || '|' || "
            "count(*) FILTER (WHERE backend_type='client backend' AND query ILIKE '%SELECT%test_item%') "
            "FROM pg_stat_activity WHERE state='active' AND pid<>pg_backend_pid();"
        )
        while not stop_evt.is_set():
            rc, so, _ = base_qa.pg_readonly_sql(sql)
            if rc == 0 and "|" in so.strip():
                a, b = so.strip().split("|", 1)
                if a.isdigit() and b.isdigit():
                    with lock:
                        pg_peak["samples"] += 1
                        pg_peak["maxCrossLaunchSearch"] = max(pg_peak["maxCrossLaunchSearch"], int(a))
                        pg_peak["maxAnyTestItemSelect"] = max(pg_peak["maxAnyTestItemSelect"], int(b))
            stop_evt.wait(0.8)

    cg_before = snapshot_cluster_cgroup()
    t0 = time.perf_counter()
    ths = [
        threading.Thread(target=ingest_worker, args=(1,), daemon=True),
        threading.Thread(target=ingest_worker, args=(2,), daemon=True),
    ]
    if with_search:
        ths.append(threading.Thread(target=search_worker, daemon=True))
        if include_second_user:
            ths.append(threading.Thread(target=second_user_worker, daemon=True))
        ths.append(threading.Thread(target=pg_poll, daemon=True))
    for th in ths:
        th.start()
    time.sleep(duration_s)
    stop_evt.set()
    for th in ths:
        th.join(timeout=25.0)
    elapsed_s = time.perf_counter() - t0
    cg_after = snapshot_cluster_cgroup()
    cgroup_delta = diff_cluster_cgroup(cg_before, cg_after)

    # Independent read-back verification (RG-07)
    rb_total, rb_mis = 0, 0
    for rec in launch_records:
        stl, _, bdl, _ = base_qa.http_req("GET", f"/api/v1/{project}/launch/uuid/{rec['uuid']}", token=ingest_tok)
        if stl == 200 and isinstance(bdl, dict) and bdl.get("id"):
            lid2 = bdl["id"]
            strb, _, bdrb, _ = base_qa.http_req(
                "GET",
                f"/api/v1/{project}/item?filter.eq.launchId={lid2}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&page.size=1",
                token=ingest_tok,
            )
            cnt = int(((bdrb or {}).get("page") or {}).get("totalElements", 0)) if strb == 200 and isinstance(bdrb, dict) else 0
            rb_total += cnt
            if cnt != rec["ackedLeaves"]:
                rb_mis += 1
        else:
            rb_mis += 1

    tot_wr = (
        w_stats["launchStartOk"] + w_stats["itemStartOk"] + w_stats["itemFinishOk"]
        + w_stats["logOk"] + w_stats["launchFinishOk"]
    )
    cl = cleanup_soak_in(ingest_tok, project)
    return {
        "arm": arm_name,
        "withSearch": with_search,
        "actualElapsedSec": round(elapsed_s, 2),
        "launchesReported": len(launch_records),
        "ackedLeafItems": w_stats["ackedLeafItems"],
        "readbackLeafItems": rb_total,
        "readbackMismatches": rb_mis,
        "readbackIntegrityPct": round(rb_total / w_stats["ackedLeafItems"] * 100.0, 3) if w_stats["ackedLeafItems"] else 0.0,
        "leafItemsPerSec": round(rb_total / elapsed_s, 3),
        "totalHttpWriteReceipts": tot_wr,
        "httpWritesPerSec": round(tot_wr / elapsed_s, 3),
        "writeLatency": base_qa.summarize_latencies(w_stats["writeLatMs"]),
        "writeErrors": w_stats["writeErrors"],
        "write5xx": w_stats["write5xx"],
        "cleanedAfterArm": cl,
        "cgroupCpu": cgroup_delta,
        "searchSummary": {
            "primaryTotal": s_stats["totalRequests"], "primary200": s_stats["http200"],
            "primary429": s_stats["http429"], "primary5xx": s_stats["http5xx"],
            "otherErr": s_stats["otherErr"],
            "complex200": s_stats["complex200"], "general200": s_stats["general200"],
            "maxCoveredLaunches": s_stats["maxCoveredLaunches"],
            "maxEstimatedCoveredItems": s_stats["maxEstimatedCoveredItems"],
            "primaryLatency": base_qa.summarize_latencies(s_stats["latenciesMs"]),
            "complexLatencyUnderSoak": base_qa.summarize_latencies(s_stats["complexLatMs"]),
            "evidence200": s_stats["evidence200"], "evidenceErr": s_stats["evidenceErr"],
            "secondUserOverlap": u2_stats,
        } if with_search else None,
        "pgActivePeak": pg_peak if with_search else None,
    }


def aggregate_paired_arms(arms: List[Dict[str, Any]]) -> Dict[str, Any]:
    a_arms = [a for a in arms if not a["withSearch"]]
    b_arms = [a for a in arms if a["withSearch"]]
    a_rates = [a["leafItemsPerSec"] for a in a_arms]
    b_rates = [b["leafItemsPerSec"] for b in b_arms]
    mean_a, mean_b = statistics.mean(a_rates), statistics.mean(b_rates)
    drop_pct = (mean_a - mean_b) / mean_a * 100.0 if mean_a else 0.0
    pair_drops = [round((a_rates[i] - b_rates[i]) / a_rates[i] * 100.0, 2) for i in range(min(len(a_rates), len(b_rates)))]
    cv_pct = (statistics.stdev(a_rates) / mean_a * 100.0) if len(a_rates) > 1 and mean_a else 0.0

    a_wr = [a["httpWritesPerSec"] for a in a_arms]
    b_wr = [b["httpWritesPerSec"] for b in b_arms]
    wr_drop = (statistics.mean(a_wr) - statistics.mean(b_wr)) / statistics.mean(a_wr) * 100.0

    p_req = sum(b["searchSummary"]["primaryTotal"] for b in b_arms)
    p_429 = sum(b["searchSummary"]["primary429"] for b in b_arms)
    u2_req = sum(b["searchSummary"]["secondUserOverlap"]["total"] for b in b_arms)
    u2_429 = sum(b["searchSummary"]["secondUserOverlap"]["http429"] for b in b_arms)
    all_req, all_429 = p_req + u2_req, p_429 + u2_429
    all_5xx = sum(b["searchSummary"]["primary5xx"] + b["searchSummary"]["secondUserOverlap"]["http5xx"] for b in b_arms)
    wr_5xx = sum(a["write5xx"] for a in arms)
    tot_ack = sum(a["ackedLeafItems"] for a in arms)
    tot_rb = sum(a["readbackLeafItems"] for a in arms)
    tot_mis = sum(a["readbackMismatches"] for a in arms)
    peak_cl = max(b["pgActivePeak"]["maxCrossLaunchSearch"] for b in b_arms)

    # Cgroup CPU summaries across Arm B
    def avg_cg(pod_k: str, field: str, subset: List[Dict[str, Any]]) -> Optional[float]:
        vals = [x["cgroupCpu"][pod_k][field] for x in subset if x.get("cgroupCpu", {}).get(pod_k)]
        return round(statistics.mean(vals), 3) if vals else None

    return {
        "meanBaselineLeavesPerSec": round(mean_a, 3),
        "meanSearchLeavesPerSec": round(mean_b, 3),
        "leafThroughputDropPct": round(drop_pct, 2),
        "pairDropsPct": pair_drops,
        "worstPairDropPct": max(pair_drops) if pair_drops else None,
        "baselineCvPct": round(cv_pct, 2),
        "meanBaselineHttpWritesPerSec": round(statistics.mean(a_wr), 3),
        "meanSearchHttpWritesPerSec": round(statistics.mean(b_wr), 3),
        "httpWritesDropPct": round(wr_drop, 2),
        "primarySearchRequests": p_req, "primarySearch429": p_429,
        "secondUserRequests": u2_req, "secondUser429": u2_429,
        "combinedSearchRequests": all_req, "combinedSearch429": all_429,
        "primaryRate429Pct": round(p_429 / p_req * 100.0, 2) if p_req else 0.0,
        "combinedRate429Pct": round(all_429 / all_req * 100.0, 2) if all_req else 0.0,
        "totalSearch5xx": all_5xx, "totalWrite5xx": wr_5xx,
        "totalAckedLeafItems": tot_ack, "totalReadbackLeafItems": tot_rb, "totalReadbackMismatches": tot_mis,
        "readbackIntegrityPct": round(tot_rb / tot_ack * 100.0, 3) if tot_ack else 0.0,
        "peakPgCrossLaunchSearchQueries": peak_cl,
        "cgroupArmAMean": {
            "apiCores": avg_cg("reportportalApi", "coresUsed", a_arms),
            "apiThrPct": avg_cg("reportportalApi", "throttledPeriodsPct", a_arms),
            "pgCores": avg_cg("reportportalPostgresql", "coresUsed", a_arms),
            "pgThrPct": avg_cg("reportportalPostgresql", "throttledPeriodsPct", a_arms),
            "bffCores": avg_cg("rpPortfolio", "coresUsed", a_arms),
        },
        "cgroupArmBMean": {
            "apiCores": avg_cg("reportportalApi", "coresUsed", b_arms),
            "apiThrPct": avg_cg("reportportalApi", "throttledPeriodsPct", b_arms),
            "pgCores": avg_cg("reportportalPostgresql", "coresUsed", b_arms),
            "pgThrPct": avg_cg("reportportalPostgresql", "throttledPeriodsPct", b_arms),
            "bffCores": avg_cg("rpPortfolio", "coresUsed", b_arms),
            "bffThrPct": avg_cg("rpPortfolio", "throttledPeriodsPct", b_arms),
        },
        "gates": {
            "RG-01_dropLe10Pct": drop_pct <= 10.0,
            "RG-02_primary429Lt5Pct": (p_429 / p_req * 100.0) < 5.0 if p_req else True,
            "RG-02_combined429Lt5Pct": (all_429 / all_req * 100.0) < 5.0 if all_req else True,
            "RG-05_zero5xx": (all_5xx == 0 and wr_5xx == 0),
            "RG-06_peakPgLe1": peak_cl <= 1,
            "RG-07_readback100Pct": (tot_rb == tot_ack and tot_mis == 0 and tot_ack > 0),
        },
    }


# ---------------------------------------------------------------------------
# Phase 2: W1 (30s warmup + 6x62s A1-B1-A2-B2-A3-B3 on qi-fte-poc)
# ---------------------------------------------------------------------------
def phase_w1() -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    proj = base_qa.DISPOSABLE_PROJECT
    cleanup_soak_in(admin_tok, proj)
    base_qa.get_or_create_anchor_filter(admin_tok, proj)
    fix = discover_project_search_fixtures(admin_tok, proj)

    suf = secrets.token_hex(3)
    login = f"qa_s21_w1_{suf}"
    pw = f"Qa{secrets.token_hex(6)}!1w"
    created = False
    try:
        if create_user_for_project(admin_tok, login, pw, proj, "MEMBER")[0] in (200, 201):
            created = True
            search_tok = base_qa.oauth_login(login, pw)
        else:
            search_tok = admin_tok
        print("[W1] 30s warmup (discarded)...", flush=True)
        _ = run_soak_arm_rc3(proj, "warm", True, 30.0, admin_tok, search_tok, fix, suf)
        time.sleep(10.0)

        arms = []
        for name, ws in [("A1", False), ("B1", True), ("A2", False), ("B2", True), ("A3", False), ("B3", True)]:
            print(f"[W1] starting {name} (search={ws}, 62s)...", flush=True)
            r = run_soak_arm_rc3(proj, name, ws, 62.0, admin_tok, search_tok, fix, suf)
            arms.append(r)
            print(f"[W1] {name}: {r['readbackLeafItems']}/{r['ackedLeafItems']} ({r['leafItemsPerSec']} l/s) cg={r['cgroupCpu']} search={r['searchSummary']}", flush=True)
            if name != "B3":
                time.sleep(10.0)

        agg = aggregate_paired_arms(arms)
        return {
            "executedAt": base_qa.utc_now(),
            "workload": "W1_continuous_search_saturated_2worker_6x62s",
            "project": proj,
            "usedNonAdminMember": created,
            "arms": arms,
            "aggregates": agg,
        }
    finally:
        cleanup_soak_in(admin_tok, proj)
        if created:
            base_qa.delete_disposable_user(admin_tok, login)


# ---------------------------------------------------------------------------
# Phase 3: W2 (Fixed-rate 45 leaves/s ~ 100 wr/s, 4x60s A1-B1-A2-B2)
# ---------------------------------------------------------------------------
def phase_w2() -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    proj = base_qa.DISPOSABLE_PROJECT
    cleanup_soak_in(admin_tok, proj)
    fix = discover_project_search_fixtures(admin_tok, proj)

    suf = secrets.token_hex(3)
    login = f"qa_s21_w2_{suf}"
    pw = f"Qa{secrets.token_hex(6)}!2w"
    created = False
    try:
        if create_user_for_project(admin_tok, login, pw, proj, "MEMBER")[0] in (200, 201):
            created = True
            search_tok = base_qa.oauth_login(login, pw)
        else:
            search_tok = admin_tok
        arms = []
        for name, ws in [("A1", False), ("B1", True), ("A2", False), ("B2", True)]:
            print(f"[W2] starting {name} (fixed 45 l/s, search={ws}, 60s)...", flush=True)
            r = run_soak_arm_rc3(proj, name, ws, 60.0, admin_tok, search_tok, fix, suf, fixed_leaves_per_sec=45.0)
            arms.append(r)
            print(f"[W2] {name}: {r['readbackLeafItems']}/{r['ackedLeafItems']} ({r['leafItemsPerSec']} l/s, wrP95={r['writeLatency']['p95Ms']}ms) search={r['searchSummary']}", flush=True)
            if name != "B2":
                time.sleep(8.0)

        agg = aggregate_paired_arms(arms)
        return {
            "executedAt": base_qa.utc_now(),
            "workload": "W2_fixed_rate_45_leaves_per_sec_4x60s",
            "targetLeavesPerSec": 45.0,
            "project": proj,
            "usedNonAdminMember": created,
            "arms": arms,
            "aggregates": agg,
        }
    finally:
        cleanup_soak_in(admin_tok, proj)
        if created:
            base_qa.delete_disposable_user(admin_tok, login)


# ---------------------------------------------------------------------------
# Phase 4: W3 (Single-user, Multi-user 3 viewers, Burst 3x5) + Standalone Latency
# ---------------------------------------------------------------------------
def phase_w3_and_latency() -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    proj = base_qa.DISPOSABLE_PROJECT
    cleanup_soak_in(admin_tok, proj)
    fix = discover_project_search_fixtures(admin_tok, proj)
    env0, ia0, ia1 = fix["envVals"][0], fix["iattrs"][0], (fix["iattrs"][1] if len(fix["iattrs"]) > 1 else "layer:api")
    f80, f14, t_end = fix["from80dMs"], fix["from14dMs"], fix["latestMs"]

    suf = secrets.token_hex(3)
    created: List[str] = []
    tokens: List[str] = []
    try:
        for idx in range(3):
            lg = f"qa_s21_u{idx}_{suf}"
            pw = f"Qa{secrets.token_hex(6)}!3{idx}"
            if create_user_for_project(admin_tok, lg, pw, proj, "MEMBER")[0] in (200, 201):
                created.append(lg)
                tokens.append(base_qa.oauth_login(lg, pw))
        while len(tokens) < 3:
            tokens.append(admin_tok)

        def run_realistic_user_workflow(name: str, viewer_toks: List[str], min_sleep: float, max_sleep: float, dur_s: float) -> Dict[str, Any]:
            stop_evt = threading.Event()
            lock = threading.Lock()
            l_recs: List[Dict[str, Any]] = []
            w_acked = [0]
            w_err = [0]
            u_stats = {"searchTotal": 0, "search200": 0, "search429": 0, "search5xx": 0, "latMs": [], "ev200": 0, "evErr": 0}

            def iso_now() -> str:
                return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"

            def ing(wid: int) -> None:
                seq = 0
                while not stop_evt.is_set():
                    seq += 1
                    st_l, _, bd_l, _ = base_qa.http_req("POST", f"/api/v1/{proj}/launch", token=admin_tok, body={"name": f"soak-w3-{suf}-{name}-w{wid}-{seq}", "startTime": iso_now(), "mode": "DEFAULT"}, timeout=15.0)
                    if st_l not in (200, 201) or not isinstance(bd_l, dict) or not bd_l.get("id"):
                        with lock: w_err[0] += 1
                        continue
                    luuid = bd_l["id"]
                    ack = 0
                    for i in range(25):
                        if stop_evt.is_set() and i >= 1: break
                        sti, _, bdi, _ = base_qa.http_req("POST", f"/api/v1/{proj}/item", token=admin_tok, body={"name": f"w3_c_{seq}_{i}", "startTime": iso_now(), "type": "STEP", "launchUuid": luuid, "hasStats": True}, timeout=15.0)
                        if sti not in (200, 201) or not isinstance(bdi, dict) or not bdi.get("id"):
                            with lock: w_err[0] += 1
                            continue
                        stf, _, _, _ = base_qa.http_req("PUT", f"/api/v1/{proj}/item/{bdi['id']}", token=admin_tok, body={"endTime": iso_now(), "status": "PASSED", "launchUuid": luuid}, timeout=15.0)
                        if stf in (200, 201):
                            ack += 1
                            with lock: w_acked[0] += 1
                    base_qa.http_req("PUT", f"/api/v1/{proj}/launch/{luuid}/finish", token=admin_tok, body={"endTime": iso_now()}, timeout=15.0)
                    with lock: l_recs.append({"uuid": luuid, "acked": ack})

            queries = [
                f"status=FAILED&fromMs={f14}&toMs={t_end}&pageSize=50",
                f"scenarioName=margin&fromMs={f80}&toMs={t_end}&pageSize=50",
                f"lattr=pf.env:{urllib.parse.quote(env0)}&iattr={urllib.parse.quote(ia0)}&fromMs={f80}&toMs={t_end}&pageSize=50",
                f"lattr=pf.env:{urllib.parse.quote(env0)}&scenarioName=margin&fromMs={f80}&toMs={t_end}&pageSize=50",
            ]

            def viewer(vidx: int, vtok: str) -> None:
                rng = random.Random(20261207 + vidx * 97)
                if stop_evt.wait(rng.uniform(0.5, 4.0)):
                    return
                q_i = vidx
                while not stop_evt.is_set():
                    qs = queries[q_i % len(queries)]
                    q_i += 1
                    st, _, bd, ms = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=vtok, raw_query=qs, timeout=20.0)
                    with lock:
                        u_stats["searchTotal"] += 1
                        if st == 200:
                            u_stats["search200"] += 1
                            u_stats["latMs"].append(ms)
                        elif st == 429: u_stats["search429"] += 1
                        elif st >= 500: u_stats["search5xx"] += 1
                    if st == 200 and isinstance(bd, dict):
                        pag = bd.get("pagination") or {}
                        its = bd.get("items") or []
                        # Page flip
                        if pag.get("hasNext") and pag.get("nextCursor") and not stop_evt.is_set():
                            time.sleep(0.8)
                            st2, _, _, ms2 = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=vtok, raw_query=f"{qs}&cursor={urllib.parse.quote(pag['nextCursor'])}", timeout=20.0)
                            with lock:
                                u_stats["searchTotal"] += 1
                                if st2 == 200: u_stats["search200"] += 1; u_stats["latMs"].append(ms2)
                                elif st2 == 429: u_stats["search429"] += 1
                                elif st2 >= 500: u_stats["search5xx"] += 1
                        # 2 detail previews
                        for row in its[:2]:
                            if stop_evt.is_set(): break
                            ste, _, _, _ = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/items/{row['itemId']}/evidence?launchId={row['launchId']}&mode=search_preview", token=vtok, timeout=15.0)
                            with lock:
                                if ste == 200: u_stats["ev200"] += 1
                                else: u_stats["evErr"] += 1
                    if stop_evt.wait(rng.uniform(min_sleep, max_sleep)):
                        break

            t0 = time.perf_counter()
            ths = [threading.Thread(target=ing, args=(1,), daemon=True), threading.Thread(target=ing, args=(2,), daemon=True)]
            for vi, vt in enumerate(viewer_toks):
                ths.append(threading.Thread(target=viewer, args=(vi, vt), daemon=True))
            for th in ths: th.start()
            time.sleep(dur_s)
            stop_evt.set()
            for th in ths: th.join(timeout=25.0)
            el = time.perf_counter() - t0
            rb = 0
            for r in l_recs:
                stl, _, bdl, _ = base_qa.http_req("GET", f"/api/v1/{proj}/launch/uuid/{r['uuid']}", token=admin_tok)
                if stl == 200 and isinstance(bdl, dict) and bdl.get("id"):
                    _, _, bdr, _ = base_qa.http_req("GET", f"/api/v1/{proj}/item?filter.eq.launchId={bdl['id']}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&page.size=1", token=admin_tok)
                    rb += int(((bdr or {}).get("page") or {}).get("totalElements", 0))
            cleanup_soak_in(admin_tok, proj)
            r429 = round(u_stats["search429"] / u_stats["searchTotal"] * 100.0, 2) if u_stats["searchTotal"] else 0.0
            return {
                "name": name, "viewers": len(viewer_toks), "elapsedSec": round(el, 2),
                "ackedLeaves": w_acked[0], "readbackLeaves": rb,
                "readback100Pct": rb == w_acked[0] and w_acked[0] > 0,
                "leavesPerSec": round(rb / el, 3), "writeErrors": w_err[0],
                "searchTotal": u_stats["searchTotal"], "search200": u_stats["search200"],
                "search429": u_stats["search429"], "rate429Pct": r429,
                "search5xx": u_stats["search5xx"],
                "searchLatency": base_qa.summarize_latencies(u_stats["latMs"]),
                "evidence200": u_stats["ev200"], "evidenceErr": u_stats["evErr"],
                "rg02PassLt5Pct": r429 < 5.0,
                "rg05PassZero5xx": u_stats["search5xx"] == 0,
            }

        print("[W3] Running W3a Single-User (62s)...", flush=True)
        w3a = run_realistic_user_workflow("W3a_single_user", [tokens[0]], 9.0, 11.0, 62.0)
        print("[W3] W3a:", json.dumps(w3a), flush=True)
        time.sleep(5.0)
        print("[W3] Running W3b Multi-User 3 independent viewers (62s)...", flush=True)
        w3b = run_realistic_user_workflow("W3b_multi_user_3viewers", tokens[:3], 10.0, 15.0, 62.0)
        print("[W3] W3b:", json.dumps(w3b), flush=True)
        time.sleep(5.0)

        # W3c Burst: 3 bursts of 5 simultaneous requests
        bursts = []
        burst_qs = f"lattr=pf.env:{urllib.parse.quote(env0)}&iattr={urllib.parse.quote(ia0)}&fromMs={f80}&toMs={t_end}&pageSize=50"
        for b_idx in range(1, 4):
            bar = threading.Barrier(5)
            def fire(ti: int) -> Dict[str, Any]:
                bar.wait()
                st, hdr, bd, ms = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=tokens[ti % 3], raw_query=burst_qs, timeout=20.0)
                return {"status": st, "error": (bd or {}).get("error") if isinstance(bd, dict) else None, "retryAfter": hdr.get("retry-after"), "ms": ms}
            with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
                res = list(ex.map(fire, range(5)))
            c200 = sum(1 for x in res if x["status"] == 200)
            c429 = sum(1 for x in res if x["status"] == 429 and x["error"] == "search_busy" and x["retryAfter"] == "2")
            c5xx = sum(1 for x in res if x["status"] >= 500)
            # Retry recovery after Retry-After=2s
            time.sleep(2.1)
            st_rec, _, _, ms_rec = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=tokens[0], raw_query=burst_qs, timeout=20.0)
            bursts.append({
                "burst": b_idx, "http200": c200, "http429RetryAfter2": c429, "http5xx": c5xx,
                "recoveryAfter2sStatus": st_rec, "recoveryMs": ms_rec,
                "pass": c200 == 1 and c429 == 4 and c5xx == 0 and st_rec == 200,
            })
            time.sleep(1.0)
        w3c = {"bursts": bursts, "allPass": all(b["pass"] for b in bursts)}
        print("[W3] W3c Burst:", json.dumps(w3c), flush=True)

        # Standalone warm latency N=10 on qi-fte-poc 50L at (2 API, 2 PG)
        def bench(pid: str, qs: str, gate_ms: Optional[float], gid: str) -> Dict[str, Any]:
            stc, _, bdc, msc = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=tokens[0], raw_query=qs, timeout=20.0)
            w, err, e5 = [], 0, 0
            for _ in range(10):
                st, _, _, ms = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/executions/search", token=tokens[0], raw_query=qs, timeout=20.0)
                if st == 200: w.append(ms)
                else:
                    err += 1
                    if st >= 500: e5 += 1
            sm = base_qa.summarize_latencies(w)
            return {"profileId": pid, "gateId": gid, "gateP95Ms": gate_ms, "coldMs": msc, "coveredLaunches": ((bdc or {}).get("coverage") or {}).get("coveredLaunchCount") if isinstance(bdc, dict) else None, "warm": sm, "errors": err, "err5xx": e5, "pass": stc == 200 and err == 0 and (gate_ms is None or (sm["p95Ms"] or 999999) <= gate_ms)}

        or_part = f"lattr=pf.env:{urllib.parse.quote(env0)}"
        if len(fix["envVals"]) >= 2:
            or_part += f"&lattr=pf.env:{urllib.parse.quote(fix['envVals'][1])}"
        if fix["andLattr"]:
            or_part += f"&lattr={urllib.parse.quote(fix['andLattr'])}"

        lats = [
            bench("LAT-01_rc3_50L_failed_14d", "status=FAILED&window=14d&windowExplicit=true&pageSize=50", 3000.0, "RG-03"),
            bench("LAT-02_rc3_50L_scenario", "scenarioName=margin&window=90d&windowExplicit=true&pageSize=50", 3000.0, "RG-03"),
            bench("LAT-03_rc3_50L_cjk", f"scenarioName={urllib.parse.quote('保證金')}&window=90d&windowExplicit=true&pageSize=50", 3000.0, "RG-03"),
            bench("LAT-04_rc3_50L_exact_tcid", f"testCaseId={urllib.parse.quote(fix['sampleTestCaseId'])}&window=90d&windowExplicit=true&pageSize=50", 3000.0, "RG-03"),
            bench("LAT-05_rc3_50L_lattr_scenario", f"lattr=pf.env:{urllib.parse.quote(env0)}&scenarioName=margin&window=90d&windowExplicit=true&pageSize=50", 3000.0, "RG-03"),
            bench("LAT-07_rc3_50L_lattr_iattr", f"lattr=pf.env:{urllib.parse.quote(env0)}&iattr={urllib.parse.quote(ia0)}&window=90d&windowExplicit=true&pageSize=50", 8000.0, "RG-04"),
            bench("LAT-08_rc3_50L_or_and_2iattr", f"{or_part}&iattr={urllib.parse.quote(ia0)}&iattr={urllib.parse.quote(ia1)}&window=90d&windowExplicit=true&pageSize=50", 8000.0, "RG-04"),
        ]
        # Preview N=10
        stc, _, _, msc = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/items/{fix['sampleItemId']}/evidence?launchId={fix['latestLaunchId']}&mode=search_preview", token=tokens[0])
        pw_ms = []
        for _ in range(10):
            st, _, _, ms = base_qa.http_req("GET", f"/portfolio/api/projects/{proj}/items/{fix['sampleItemId']}/evidence?launchId={fix['latestLaunchId']}&mode=search_preview", token=tokens[0])
            if st == 200: pw_ms.append(ms)
        lats.append({"profileId": "LAT-11_rc3_50L_preview", "gateId": "INFO", "gateP95Ms": None, "coldMs": msc, "warm": base_qa.summarize_latencies(pw_ms), "errors": 10 - len(pw_ms), "err5xx": 0, "pass": stc == 200 and len(pw_ms) == 10})

        return {
            "executedAt": base_qa.utc_now(),
            "usedNonAdminMembersCount": len(created),
            "W3a_singleUser": w3a,
            "W3b_multiUser3Viewers": w3b,
            "W3c_burst3x5": w3c,
            "standaloneLatency50L": {
                "profiles": lats,
                "RG-03_maxP95Ms": max(p["warm"]["p95Ms"] or 0 for p in lats if p["gateId"] == "RG-03"),
                "RG-04_maxP95Ms": max(p["warm"]["p95Ms"] or 0 for p in lats if p["gateId"] == "RG-04"),
                "RG-03_pass": all(p["pass"] for p in lats if p["gateId"] == "RG-03"),
                "RG-04_pass": all(p["pass"] for p in lats if p["gateId"] == "RG-04"),
                "zero5xx": sum(p["err5xx"] for p in lats) == 0,
            },
        }
    finally:
        cleanup_soak_in(admin_tok, proj)
        for lg in created:
            base_qa.delete_disposable_user(admin_tok, lg)


# ---------------------------------------------------------------------------
# Phase 5: Dense launches (qi-fte-dense-poc 10x1600 + read-only qi-ui-stress-validation 4x2000)
# ---------------------------------------------------------------------------
def phase_dense() -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    cleanup_soak_in(admin_tok, DENSE_PROJECT)
    fix = discover_project_search_fixtures(admin_tok, DENSE_PROJECT)
    env0, ia0, ia1 = fix["envVals"][0], fix["iattrs"][0], (fix["iattrs"][1] if len(fix["iattrs"]) > 1 else "layer:api")
    f80, t_end = fix["from80dMs"], fix["latestMs"]

    suf = secrets.token_hex(3)
    login = f"qa_s21_dn_{suf}"
    pw = f"Qa{secrets.token_hex(6)}!5d"
    created = False
    try:
        if create_user_for_project(admin_tok, login, pw, DENSE_PROJECT, "MEMBER")[0] in (200, 201):
            created = True
            mem_tok = base_qa.oauth_login(login, pw)
        else:
            mem_tok = admin_tok

        # 1. Verify SEARCH_MAX_ESTIMATED_ITEMS=8000 auto-trim 10L -> 5L (8000 cases)
        st_g, _, bd_g, ms_g = base_qa.http_req(
            "GET", f"/portfolio/api/projects/{DENSE_PROJECT}/executions/search",
            token=mem_tok, raw_query=f"status=FAILED&fromMs={f80}&toMs={t_end}&pageSize=50",
        )
        cov_g = (bd_g or {}).get("coverage") or {}
        guard_check = {
            "status": st_g, "ms": ms_g,
            "executionMode": (bd_g or {}).get("executionMode"),
            "candidateLaunchCount": cov_g.get("candidateLaunchCount"),
            "coveredLaunchCount": cov_g.get("coveredLaunchCount"),
            "estimatedCoveredItems": cov_g.get("estimatedCoveredItems"),
            "maxEstimatedItems": cov_g.get("maxEstimatedItems"),
            "itemBudgetTrimmedCount": cov_g.get("itemBudgetTrimmedCount"),
            "truncationReasons": cov_g.get("truncationReasons"),
            "totalAccuracy": ((bd_g or {}).get("pagination") or {}).get("totalAccuracy"),
            "pass": (
                st_g == 200
                and (bd_g or {}).get("executionMode") == "strategy_a_plus"
                and cov_g.get("candidateLaunchCount") == 10
                and cov_g.get("coveredLaunchCount") == 5
                and cov_g.get("estimatedCoveredItems") == 8000
                and cov_g.get("maxEstimatedItems") == 8000
                and cov_g.get("itemBudgetTrimmedCount") == 5
                and "estimated_item_budget_exceeded" in (cov_g.get("truncationReasons") or [])
            ),
        }
        print("[DENSE] Item-budget guard:", json.dumps(guard_check), flush=True)

        # 2. Exact page-by-page tuple reconciliation on qi-fte-dense-poc (5 trimmed launches = 8,000 cases)
        leaf_cache: Dict[Tuple[str, int], List[Dict[str, Any]]] = {}
        recons = [
            base_qa.reconcile_query(
                "DENSE_1_failed_5L_8k", DENSE_PROJECT, mem_tok, admin_tok,
                {"status": "FAILED", "pageSize": 100}, [], [], f80, t_end, "strategy_a_plus", 5, leaf_cache,
            ),
            base_qa.reconcile_query(
                "DENSE_2_lattr_iattr_5L_8k", DENSE_PROJECT, mem_tok, admin_tok,
                {"status": "FAILED", "pageSize": 100}, [f"pf.env:{env0}"], [ia0], f80, t_end, "strategy_a_plus", 5, leaf_cache,
            ),
            base_qa.reconcile_query(
                "DENSE_3_launch_attr_as_iattr_zero_leak", DENSE_PROJECT, mem_tok, admin_tok,
                {"pageSize": 50}, [f"pf.env:{env0}"], [f"pf.env:{env0}"], f80, t_end, "strategy_a_plus", 5, leaf_cache,
            ),
        ]
        # Read-only spot-check on qi-ui-stress-validation (4 x 2,000, Path D, ZERO writes!)
        now_ms = int(time.time() * 1000)
        recons.append(base_qa.reconcile_query(
            "STRESS_RO_4x2000_failed", "qi-ui-stress-validation", admin_tok, admin_tok,
            {"status": "FAILED", "pageSize": 100}, [], [], now_ms - 89 * 86_400_000, now_ms, "path_d_bounded", 18, leaf_cache,
        ))
        print("[DENSE] Reconciliations:", [(r.get("label"), r.get("pass"), r.get("oracleCount"), r.get("sutCount"), r.get("missingCount"), r.get("extraCount"), r.get("error")) for r in recons], flush=True)

        # 3. Standalone warm latency N=10 on qi-fte-dense-poc (5L = 8,000 cases) + P2/P3 flip + preview
        def d_bench(pid: str, proj_name: str, tok: str, qs: str, gate_ms: Optional[float], gid: str) -> Dict[str, Any]:
            stc, _, bdc, msc = base_qa.http_req("GET", f"/portfolio/api/projects/{proj_name}/executions/search", token=tok, raw_query=qs, timeout=20.0)
            w, err, e5 = [], 0, 0
            for _ in range(10):
                st, _, _, ms = base_qa.http_req("GET", f"/portfolio/api/projects/{proj_name}/executions/search", token=tok, raw_query=qs, timeout=20.0)
                if st == 200: w.append(ms)
                else:
                    err += 1
                    if st >= 500: e5 += 1
            sm = base_qa.summarize_latencies(w)
            return {"profileId": pid, "project": proj_name, "gateId": gid, "gateP95Ms": gate_ms, "coldMs": msc, "coveredLaunches": ((bdc or {}).get("coverage") or {}).get("coveredLaunchCount") if isinstance(bdc, dict) else None, "warm": sm, "errors": err, "err5xx": e5, "pass": stc == 200 and err == 0 and (gate_ms is None or (sm["p95Ms"] or 999999) <= gate_ms)}

        dense_lats = [
            d_bench("DENSE_LAT_failed", DENSE_PROJECT, mem_tok, f"status=FAILED&fromMs={f80}&toMs={t_end}&pageSize=50", 3000.0, "RG-03"),
            d_bench("DENSE_LAT_scenario", DENSE_PROJECT, mem_tok, f"scenarioName=margin&fromMs={f80}&toMs={t_end}&pageSize=50", 3000.0, "RG-03"),
            d_bench("DENSE_LAT_exact_tcid", DENSE_PROJECT, mem_tok, f"testCaseId={urllib.parse.quote(fix['sampleTestCaseId'])}&fromMs={f80}&toMs={t_end}&pageSize=50", 3000.0, "RG-03"),
            d_bench("DENSE_LAT_1_iattr", DENSE_PROJECT, mem_tok, f"iattr={urllib.parse.quote(ia0)}&fromMs={f80}&toMs={t_end}&pageSize=50", 8000.0, "RG-04"),
            d_bench("DENSE_LAT_2_iattr", DENSE_PROJECT, mem_tok, f"iattr={urllib.parse.quote(ia0)}&iattr={urllib.parse.quote(ia1)}&fromMs={f80}&toMs={t_end}&pageSize=50", 8000.0, "RG-04"),
            d_bench("DENSE_LAT_lattr_iattr", DENSE_PROJECT, mem_tok, f"lattr=pf.env:{urllib.parse.quote(env0)}&iattr={urllib.parse.quote(ia0)}&fromMs={f80}&toMs={t_end}&pageSize=50", 8000.0, "RG-04"),
        ]
        # P2 & P3 pagination warm N=10
        p2_ms, p3_ms = [], []
        for _ in range(10):
            _, _, b1, _ = base_qa.http_req("GET", f"/portfolio/api/projects/{DENSE_PROJECT}/executions/search", token=mem_tok, raw_query=f"status=FAILED&fromMs={f80}&toMs={t_end}&pageSize=50")
            c1 = ((b1 or {}).get("pagination") or {}).get("nextCursor")
            if c1:
                st2, _, b2, m2 = base_qa.http_req("GET", f"/portfolio/api/projects/{DENSE_PROJECT}/executions/search", token=mem_tok, raw_query=f"status=FAILED&fromMs={f80}&toMs={t_end}&pageSize=50&cursor={urllib.parse.quote(c1)}")
                if st2 == 200: p2_ms.append(m2)
                c2 = ((b2 or {}).get("pagination") or {}).get("nextCursor")
                if c2:
                    st3, _, _, m3 = base_qa.http_req("GET", f"/portfolio/api/projects/{DENSE_PROJECT}/executions/search", token=mem_tok, raw_query=f"status=FAILED&fromMs={f80}&toMs={t_end}&pageSize=50&cursor={urllib.parse.quote(c2)}")
                    if st3 == 200: p3_ms.append(m3)
        dense_lats.append({"profileId": "DENSE_LAT_P2_flip", "project": DENSE_PROJECT, "gateId": "RG-03", "gateP95Ms": 3000.0, "warm": base_qa.summarize_latencies(p2_ms), "errors": 10 - len(p2_ms), "err5xx": 0, "pass": len(p2_ms) == 10 and (base_qa.summarize_latencies(p2_ms)["p95Ms"] or 999999) <= 3000.0})
        dense_lats.append({"profileId": "DENSE_LAT_P3_flip", "project": DENSE_PROJECT, "gateId": "RG-03", "gateP95Ms": 3000.0, "warm": base_qa.summarize_latencies(p3_ms), "errors": 10 - len(p3_ms), "err5xx": 0, "pass": len(p3_ms) == 10 and (base_qa.summarize_latencies(p3_ms)["p95Ms"] or 999999) <= 3000.0})
        # Dense detail preview N=10
        dp_ms = []
        for _ in range(10):
            st, _, _, ms = base_qa.http_req("GET", f"/portfolio/api/projects/{DENSE_PROJECT}/items/{fix['sampleItemId']}/evidence?launchId={fix['latestLaunchId']}&mode=search_preview", token=mem_tok)
            if st == 200: dp_ms.append(ms)
        dense_lats.append({"profileId": "DENSE_LAT_preview", "project": DENSE_PROJECT, "gateId": "INFO", "gateP95Ms": None, "warm": base_qa.summarize_latencies(dp_ms), "errors": 10 - len(dp_ms), "err5xx": 0, "pass": len(dp_ms) == 10})

        # Read-only qi-ui-stress-validation (4x2000) warm latency N=10
        s_fix = discover_project_search_fixtures(admin_tok, "qi-ui-stress-validation")
        stress_lats = [
            d_bench("STRESS_RO_failed", "qi-ui-stress-validation", admin_tok, "status=FAILED&window=90d&windowExplicit=true&pageSize=50", 3000.0, "RG-03"),
            d_bench("STRESS_RO_iattr", "qi-ui-stress-validation", admin_tok, f"iattr={urllib.parse.quote(s_fix['iattrs'][0])}&window=90d&windowExplicit=true&pageSize=50", 8000.0, "RG-04"),
        ]
        sp_ms = []
        for _ in range(10):
            st, _, _, ms = base_qa.http_req("GET", f"/portfolio/api/projects/qi-ui-stress-validation/items/{s_fix['sampleItemId']}/evidence?launchId={s_fix['latestLaunchId']}&mode=search_preview", token=admin_tok)
            if st == 200: sp_ms.append(ms)
        stress_lats.append({"profileId": "STRESS_RO_preview", "project": "qi-ui-stress-validation", "gateId": "INFO", "gateP95Ms": None, "warm": base_qa.summarize_latencies(sp_ms), "errors": 10 - len(sp_ms), "err5xx": 0, "pass": len(sp_ms) == 10})

        # 4. 4x62s A1-B1-A2-B2 dense concurrent ingestion soak on qi-fte-dense-poc!
        print("[DENSE] 20s warmup on qi-fte-dense-poc...", flush=True)
        _ = run_soak_arm_rc3(DENSE_PROJECT, "warm", True, 20.0, admin_tok, mem_tok, fix, suf)
        time.sleep(8.0)
        d_arms = []
        for name, ws in [("A1", False), ("B1", True), ("A2", False), ("B2", True)]:
            print(f"[DENSE] starting {name} (search={ws}, 62s)...", flush=True)
            r = run_soak_arm_rc3(DENSE_PROJECT, name, ws, 62.0, admin_tok, mem_tok, fix, suf)
            d_arms.append(r)
            print(f"[DENSE] {name}: {r['readbackLeafItems']}/{r['ackedLeafItems']} ({r['leafItemsPerSec']} l/s) search={r['searchSummary']}", flush=True)
            if name != "B2":
                time.sleep(10.0)
        d_agg = aggregate_paired_arms(d_arms)

        return {
            "executedAt": base_qa.utc_now(),
            "usedNonAdminMember": created,
            "itemBudgetGuardCheck": guard_check,
            "reconciliations": recons,
            "reconciliationsAllPass": all(r["pass"] for r in recons),
            "denseWarmLatency": dense_lats,
            "stressReadOnlyWarmLatency": stress_lats,
            "denseSoak4x62s": {"arms": d_arms, "aggregates": d_agg},
        }
    finally:
        cleanup_soak_in(admin_tok, DENSE_PROJECT)
        if created:
            base_qa.delete_disposable_user(admin_tok, login)


# ---------------------------------------------------------------------------
# Phase 6: H-04 Single + 3 Consecutive Mid-SQL TCP RST Cancellations (50L + Dense 5L=8k)
# ---------------------------------------------------------------------------
def run_cancel_suite_for(admin_tok: str, project: str, label: str) -> Dict[str, Any]:
    fix = discover_project_search_fixtures(admin_tok, project)
    env0, ia0 = fix["envVals"][0], fix["iattrs"][0]
    qs = f"fromMs={fix['from80dMs']}&toMs={fix['latestMs']}&pageSize=100&lattr=pf.env:{urllib.parse.quote(env0)}&iattr={urllib.parse.quote(ia0)}"
    st_b, _, bd_b, ms_b = base_qa.http_req("GET", f"/portfolio/api/projects/{project}/executions/search", token=admin_tok, raw_query=qs, timeout=20.0)
    cov_b = (bd_b or {}).get("coverage") or {}
    abort_s = max(0.28, min(0.85, (ms_b / 1000.0) * 0.35))

    env = os.environ.copy()
    env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + env.get("PATH", "")
    env.setdefault("KUBECONFIG", str(Path.home() / ".kube" / "rp2607.config"))
    poll_script = r'''
i=0
while [ $i -lt 55 ]; do
  out=$(psql -U "${POSTGRES_USER:-rpuser}" -d "${POSTGRES_DB:-reportportal}" -t -A -c "SELECT round(extract(epoch from clock_timestamp())*1000)::bigint || '|' || pid || '|' || state || '|' || round(extract(epoch from (clock_timestamp()-query_start))*1000)::bigint FROM pg_stat_activity WHERE state='active' AND query ILIKE '%test_item%' AND pid<>pg_backend_pid();")
  if [ -n "$out" ]; then echo "$out"; fi
  sleep 0.08
  i=$((i+1))
done
'''
    trials = []
    for t_idx in (1, 2, 3):
        if t_idx > 1:
            time.sleep(8.6)
        proc = subprocess.Popen(
            ["kubectl", "exec", "-n", "reportportal", "reportportal-postgresql-0", "--", "sh", "-c", poll_script],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env,
        )
        time.sleep(0.35)
        req_ms = int(time.time() * 1000)
        sock = socket.create_connection(("rp-2607.localhost", 18080), timeout=5.0)
        sock.sendall((
            f"GET /portfolio/api/projects/{project}/executions/search?{qs} HTTP/1.1\r\n"
            f"Host: rp-2607.localhost:18080\r\nAuthorization: Bearer {admin_tok}\r\nAccept: application/json\r\nConnection: close\r\n\r\n"
        ).encode("utf-8"))
        time.sleep(abort_s)
        disc_ms = int(time.time() * 1000)
        try:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\x01\x00\x00\x00\x00\x00\x00\x00")
        except Exception:
            pass
        sock.close()
        time.sleep(0.2)
        fst, fhdr, fbd, _ = base_qa.http_req("GET", f"/portfolio/api/projects/{project}/executions/search", token=admin_tok, raw_query="window=14d&windowExplicit=true&pageSize=25")
        so, _ = proc.communicate(timeout=30)
        bef, aft, max_res, max_el = 0, 0, 0, 0
        for ln in so.splitlines():
            ps = ln.split("|")
            if len(ps) >= 4 and ps[0].isdigit():
                ts_m = int(ps[0])
                el = int(ps[3]) if ps[3].lstrip("-").isdigit() else 0
                if el > max_el: max_el = el
                if ts_m < disc_ms: bef += 1
                else:
                    aft += 1
                    max_res = max(max_res, ts_m - disc_ms)
        trials.append({
            "trial": t_idx, "abortDelayMs": disc_ms - req_ms,
            "pgActiveBefore": bef, "pgActiveAfter": aft,
            "residualAfterDisconnectMs": max_res, "maxPgElapsedMs": max_el,
            "followupStatus": fst, "followupError": (fbd or {}).get("error") if isinstance(fbd, dict) else None,
            "followupRetryAfter": fhdr.get("retry-after"),
            "coveredBy8000msHold": max_res < 8000,
        })

    # 3 Rapid Consecutive Cancellations (~200ms spacing) after waiting out DRAIN_HOLD
    time.sleep(8.6)
    proc_r = subprocess.Popen(
        ["kubectl", "exec", "-n", "reportportal", "reportportal-postgresql-0", "--", "sh", "-c", poll_script],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env,
    )
    time.sleep(0.35)
    # 1st aborts mid-SQL
    s1 = socket.create_connection(("rp-2607.localhost", 18080), timeout=5.0)
    s1.sendall((f"GET /portfolio/api/projects/{project}/executions/search?{qs} HTTP/1.1\r\nHost: rp-2607.localhost:18080\r\nAuthorization: Bearer {admin_tok}\r\nAccept: application/json\r\nConnection: close\r\n\r\n").encode())
    time.sleep(abort_s)
    try: s1.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, b"\x01\x00\x00\x00\x00\x00\x00\x00")
    except Exception: pass
    s1.close()
    # 2nd and 3rd fired 200ms apart during DRAIN_HOLD -> MUST get 429 search_busy immediately!
    rapid_followups = []
    for r_i in (2, 3):
        time.sleep(0.25)
        stx, hdrx, bdx, msx = base_qa.http_req("GET", f"/portfolio/api/projects/{project}/executions/search", token=admin_tok, raw_query=qs, timeout=10.0)
        rapid_followups.append({"attempt": r_i, "status": stx, "error": (bdx or {}).get("error") if isinstance(bdx, dict) else None, "retryAfter": hdrx.get("retry-after"), "ms": msx})
    so_r, _ = proc_r.communicate(timeout=30)
    # Group by timestamp (~100ms bucket) to count peak concurrent distinct PIDs in PG
    by_ts: Dict[int, set] = {}
    for ln in so_r.splitlines():
        ps = ln.split("|")
        if len(ps) >= 4 and ps[0].isdigit():
            by_ts.setdefault(int(ps[0]) // 80, set()).add(ps[1])
    peak_pg_rapid = max((len(v) for v in by_ts.values()), default=0)
    time.sleep(8.6)
    max_res_all = max(t["residualAfterDisconnectMs"] for t in trials)
    return {
        "label": label, "project": project,
        "baselineStatus": st_b, "baselineMs": ms_b,
        "coveredLaunches": cov_b.get("coveredLaunchCount"),
        "estimatedCoveredItems": cov_b.get("estimatedCoveredItems"),
        "singleAbortTrials": trials,
        "maxResidualMs": max_res_all,
        "headroomUnder8000msMs": 8000 - max_res_all,
        "rapidConsecutive3Aborts": {
            "followups": rapid_followups,
            "peakPgDistinctPids": peak_pg_rapid,
            "allRapidFollowups429": all(f["status"] == 429 and f["error"] == "search_busy" for f in rapid_followups),
            "pass": peak_pg_rapid <= 1 and all(f["status"] == 429 and f["error"] == "search_busy" for f in rapid_followups),
        },
        "pass": (
            all(t["followupStatus"] == 429 and t["coveredBy8000msHold"] for t in trials)
            and peak_pg_rapid <= 1
            and all(f["status"] == 429 for f in rapid_followups)
        ),
    }


def phase_h4_cancel() -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    _, st_to, _ = base_qa.pg_readonly_sql("SHOW statement_timeout;")
    poc_res = run_cancel_suite_for(admin_tok, base_qa.DISPOSABLE_PROJECT, "qi_fte_poc_50L_4000cases")
    print("[H4-CANCEL] qi-fte-poc:", json.dumps(poc_res), flush=True)
    dense_res = run_cancel_suite_for(admin_tok, DENSE_PROJECT, "qi_fte_dense_poc_5L_8000cases")
    print("[H4-CANCEL] qi-fte-dense-poc:", json.dumps(dense_res), flush=True)
    _, pgl, _ = base_qa.run_cmd(["kubectl", "logs", "reportportal-postgresql-0", "-n", "reportportal", "--since=4m"])
    pq_hits = len(re.findall(r"canceling statement due to user request", pgl, re.I))
    return {
        "executedAt": base_qa.utc_now(),
        "pgStatementTimeout": st_to.strip(),
        "pgPqCancelLogHits": pq_hits,
        "upstreamNote": "Upstream service-api:5.15.6 emits 0 PQcancel calls and PG statement_timeout=0; BFF DRAIN_HOLD (8,000 ms heavy) mitigates overlapping orphaned SQL (peakPg <= 1).",
        "qiFtePoc": poc_res,
        "qiFteDensePoc": dense_res,
        "pass": poc_res["pass"] and dense_res["pass"],
    }


# ---------------------------------------------------------------------------
# Phase 7: H-04 Live Deployment Transitions under Continuous 100ms Fresh + Keep-Alive Traffic + Redaction
# ---------------------------------------------------------------------------
def probe_transition(
    name: str,
    action_fn,
    admin_tok: str,
    trigger_inflight_search: bool = False,
) -> Dict[str, Any]:
    stop_evt = threading.Event()
    lock = threading.Lock()
    fresh_h: Dict[str, int] = {}
    ka_h: Dict[str, int] = {}
    fresh_s: Dict[str, int] = {}
    ka_s: Dict[str, int] = {}
    pod_stats = {"maxReady": 0, "maxSearchEnabledReady": 0, "samples": 0}
    inflight_res: Dict[str, Any] = {}

    def bump(d: Dict[str, int], key: str) -> None:
        with lock:
            d[key] = d.get(key, 0) + 1

    def fresh_worker(path: str, bucket: Dict[str, int], use_auth: bool) -> None:
        while not stop_evt.is_set():
            try:
                st, _, _, _ = base_qa.http_req("GET", path, token=admin_tok if use_auth else None, timeout=6.0)
                bump(bucket, str(st))
            except Exception as e:
                bump(bucket, f"ERR:{type(e).__name__}")
            stop_evt.wait(0.10)

    def ka_worker(path: str, bucket: Dict[str, int], use_auth: bool) -> None:
        conn: Optional[http.client.HTTPConnection] = None
        hdrs = {"Accept": "application/json", "Connection": "keep-alive"}
        if use_auth:
            hdrs["Authorization"] = f"Bearer {admin_tok}"
        while not stop_evt.is_set():
            try:
                if conn is None:
                    conn = http.client.HTTPConnection("rp-2607.localhost", 18080, timeout=6.0)
                conn.request("GET", path, headers=hdrs)
                resp = conn.getresponse()
                resp.read()
                bump(bucket, str(resp.status))
                if resp.getheader("connection", "").lower() == "close":
                    conn.close()
                    conn = None
            except Exception as e:
                bump(bucket, f"ERR:{type(e).__name__}")
                if conn:
                    try: conn.close()
                    except Exception: pass
                    conn = None
            stop_evt.wait(0.10)
        if conn:
            try: conn.close()
            except Exception: pass

    def pod_watcher() -> None:
        while not stop_evt.is_set():
            rc, out, _ = base_qa.run_cmd([
                "kubectl", "get", "pods", "-n", "rp-portfolio",
                "-l", "app.kubernetes.io/name=rp-portfolio", "-o", "json",
            ], timeout=8.0)
            if rc == 0 and out.strip():
                pdata = json.loads(out)
                ready_n, search_ready_n = 0, 0
                for it in pdata.get("items", []):
                    deleting = bool(it["metadata"].get("deletionTimestamp"))
                    conds = it.get("status", {}).get("conditions") or []
                    is_ready = any(c.get("type") == "Ready" and c.get("status") == "True" for c in conds)
                    if is_ready and not deleting:
                        ready_n += 1
                        envs = {e["name"]: e.get("value") for e in it["spec"]["containers"][0].get("env", [])}
                        if envs.get("ENABLE_CROSS_LAUNCH_SEARCH") == "true":
                            search_ready_n += 1
                with lock:
                    pod_stats["samples"] += 1
                    pod_stats["maxReady"] = max(pod_stats["maxReady"], ready_n)
                    pod_stats["maxSearchEnabledReady"] = max(pod_stats["maxSearchEnabledReady"], search_ready_n)
            stop_evt.wait(0.35)

    search_path = f"/portfolio/api/projects/{base_qa.DISPOSABLE_PROJECT}/executions/search?window=14d&windowExplicit=true&pageSize=25"
    ths = [
        threading.Thread(target=fresh_worker, args=("/portfolio/healthz", fresh_h, False), daemon=True),
        threading.Thread(target=ka_worker, args=("/portfolio/healthz", ka_h, False), daemon=True),
        threading.Thread(target=fresh_worker, args=(search_path, fresh_s, True), daemon=True),
        threading.Thread(target=ka_worker, args=(search_path, ka_s, True), daemon=True),
        threading.Thread(target=pod_watcher, daemon=True),
    ]
    for th in ths: th.start()
    time.sleep(0.5)

    inflight_th = None
    if trigger_inflight_search:
        def run_inflight() -> None:
            st, _, _, ms = base_qa.http_req(
                "GET", f"/portfolio/api/projects/{DENSE_PROJECT}/executions/search",
                token=admin_tok, raw_query="lattr=pf.env:sit&iattr=component:margin-calc&window=90d&windowExplicit=true&pageSize=50", timeout=20.0,
            )
            inflight_res["status"] = st
            inflight_res["ms"] = ms
        inflight_th = threading.Thread(target=run_inflight, daemon=True)
        inflight_th.start()
        time.sleep(0.3)

    t0 = time.perf_counter()
    rc_act, _, err_act = action_fn()
    act_sec = round(time.perf_counter() - t0, 2)
    if inflight_th:
        inflight_th.join(timeout=20.0)
    time.sleep(1.5)
    stop_evt.set()
    for th in ths: th.join(timeout=10.0)

    # Immediate post-transition probe
    st_post, _, bd_post, ms_post = base_qa.http_req("GET", search_path, token=admin_tok, timeout=10.0)
    return {
        "transition": name,
        "actionRc": rc_act,
        "actionSec": act_sec,
        "podStats": pod_stats,
        "healthzFresh": fresh_h,
        "healthzKeepAlive": ka_h,
        "searchFresh": fresh_s,
        "searchKeepAlive": ka_s,
        "inflightSearch": inflight_res if trigger_inflight_search else None,
        "immediatePostStatus": st_post,
        "immediatePostError": (bd_post or {}).get("error") if isinstance(bd_post, dict) else None,
        "immediatePostMs": ms_post,
    }


def phase_h4_rollout() -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    allowed_csv = "clearing\\,qi-fte-poc\\,qi-fte-dense-poc\\,qi-ui-stress-validation\\,nick_personal"
    expected_csv = "qi-fte-poc\\,qi-fte-dense-poc"

    # 1. true -> false (RollingUpdate w/ preStop: sleep 5, timed kill-switch < 30s)
    t_tf = probe_transition(
        "true_to_false_kill_switch",
        lambda: base_qa.run_cmd([
            "helm", "upgrade", "rp-portfolio", "deploy/helm/rp-portfolio", "-n", "rp-portfolio",
            "-f", VALUES_REV18, "--set", "image.tag=0.6.0-rc3", "--set", "search.enabled=false",
            "--wait", "--timeout", "90s",
        ], timeout=100.0),
        admin_tok,
    )
    def has_err_or_5xx(d: Dict[str, int]) -> int:
        return sum(v for k, v in d.items() if k.startswith("ERR:") or k in ("500", "502", "503", "504"))
    t_tf["zero503_504_socketErrors"] = (
        has_err_or_5xx(t_tf["healthzFresh"]) == 0
        and has_err_or_5xx(t_tf["healthzKeepAlive"]) == 0
        and has_err_or_5xx(t_tf["searchFresh"]) == 0
        and has_err_or_5xx(t_tf["searchKeepAlive"]) == 0
    )
    t_tf["pass"] = (
        t_tf["actionRc"] == 0 and t_tf["actionSec"] < 30.0
        and t_tf["immediatePostStatus"] == 404 and t_tf["immediatePostError"] == "search_feature_disabled"
        and t_tf["podStats"]["maxSearchEnabledReady"] <= 1
        and t_tf["zero503_504_socketErrors"]
    )
    print("[H4-ROLLOUT] true->false:", json.dumps(t_tf), flush=True)

    # 2. false -> true (Recreate)
    t_ft = probe_transition(
        "false_to_true_recreate",
        lambda: base_qa.run_cmd([
            "helm", "upgrade", "rp-portfolio", "deploy/helm/rp-portfolio", "-n", "rp-portfolio",
            "-f", VALUES_REV18, "--set", "image.tag=0.6.0-rc3", "--set", "search.enabled=true",
            "--set", f"search.allowedProjects={allowed_csv}",
            "--set", f"search.expectedAnchorProjects={expected_csv}",
            "--wait", "--timeout", "90s",
        ], timeout=100.0),
        admin_tok,
    )
    t_ft["pass"] = (
        t_ft["actionRc"] == 0
        and t_ft["podStats"]["maxSearchEnabledReady"] <= 1
        and t_ft["podStats"]["maxReady"] <= 1
        and t_ft["immediatePostStatus"] in (200, 429)
    )
    print("[H4-ROLLOUT] false->true:", json.dumps(t_ft), flush=True)

    # 3. true -> true (rollout restart WITH an active in-flight search!)
    t_tt = probe_transition(
        "true_to_true_restart_with_inflight_search",
        lambda: base_qa.run_cmd(
            ["sh", "-c", "kubectl rollout restart deploy/rp-portfolio -n rp-portfolio && kubectl rollout status deploy/rp-portfolio -n rp-portfolio --timeout=90s"],
            timeout=100.0,
        ),
        admin_tok,
        trigger_inflight_search=True,
    )
    t_tt["pass"] = (
        t_tt["actionRc"] == 0
        and t_tt["podStats"]["maxSearchEnabledReady"] <= 1
        and t_tt["podStats"]["maxReady"] <= 1
        and t_tt["immediatePostStatus"] in (200, 429)
    )
    print("[H4-ROLLOUT] true->true:", json.dumps(t_tt), flush=True)

    # 4. Log redaction check with ephemeral random sentinel (NEVER persisted!)
    sent = f"rc3sent{secrets.token_hex(4)}"
    st_s, hdr_s, _, _ = base_qa.http_req(
        "GET", f"/portfolio/api/projects/{base_qa.DISPOSABLE_PROJECT}/executions/search",
        token=admin_tok, raw_query=f"scenarioName={sent}&window=90d&windowExplicit=true&pageSize=25",
    )
    time.sleep(0.3)
    rc_l, bff_logs, _ = base_qa.run_cmd(["kubectl", "logs", "deploy/rp-portfolio", "-n", "rp-portfolio", "--tail=400"])
    redaction = {
        "probeStatus": st_s,
        "hasPrivateNoStore": base_qa.header_check(hdr_s)["hasPrivateNoStore"],
        "sentinelHits": bff_logs.count(sent),
        "tokenPrefixHits": bff_logs.count(admin_tok[:18]),
        "jwtHits": len(re.findall(r"eyJ[A-Za-z0-9_-]{10,}", bff_logs)),
        "queryStringHits": len(re.findall(r"\?(?:scenarioName|testCaseId|lattr|iattr|cursor)=", bff_logs)),
        "linesScanned": len(bff_logs.splitlines()),
        "pass": (
            rc_l == 0 and st_s == 200
            and bff_logs.count(sent) == 0
            and bff_logs.count(admin_tok[:18]) == 0
            and len(re.findall(r"eyJ[A-Za-z0-9_-]{10,}", bff_logs)) == 0
            and len(re.findall(r"\?(?:scenarioName|testCaseId|lattr|iattr|cursor)=", bff_logs)) == 0
        ),
    }
    return {
        "executedAt": base_qa.utc_now(),
        "trueToFalse": t_tf,
        "falseToTrue": t_ft,
        "trueToTrueWithInflight": t_tt,
        "logRedaction": redaction,
        "pass": t_tf["pass"] and t_ft["pass"] and t_tt["pass"] and redaction["pass"],
    }


# ---------------------------------------------------------------------------
# Phase 8: Mandatory Cleanup & Final Integrity Verification
# ---------------------------------------------------------------------------
def phase_cleanup(doc: Dict[str, Any]) -> Dict[str, Any]:
    _, admin_tok = base_qa.get_admin_token()
    soak_poc_cl = cleanup_soak_in(admin_tok, base_qa.DISPOSABLE_PROJECT)

    # Delete disposable qi-fte-dense-poc project completely!
    dense_del: Dict[str, Any] = {"deleted": False}
    st_dp, _, bd_dp, _ = base_qa.http_req("GET", f"/api/v1/project/{DENSE_PROJECT}", token=admin_tok)
    if st_dp == 200 and isinstance(bd_dp, dict) and bd_dp.get("projectId"):
        pid = bd_dp["projectId"]
        cleanup_soak_in(admin_tok, DENSE_PROJECT)
        d_st, _, _, _ = base_qa.http_req("DELETE", f"/api/v1/project/{pid}", token=admin_tok)
        st_verify, _, _, _ = base_qa.http_req("GET", f"/api/v1/project/{DENSE_PROJECT}", token=admin_tok)
        dense_del = {"projectId": pid, "deleteStatus": d_st, "postDeleteGetStatus": st_verify, "deleted": d_st in (200, 204) and st_verify == 404}
    elif st_dp == 404:
        dense_del = {"deleted": True, "note": "Already absent"}

    # Clean any leftover qa_s21_* or qa_v3_* users
    deleted_users = []
    for pref in ("qa_s21_", "qa_v3_"):
        st_u, _, bd_u, _ = base_qa.http_req("GET", f"/api/users/all?filter.cnt.user={pref}&page.page=1&page.size=50", token=admin_tok)
        if st_u == 200 and isinstance(bd_u, dict):
            for u in bd_u.get("content", []):
                uid_str = str(u.get("userId") or "")
                if uid_str.startswith(pref):
                    deleted_users.append(base_qa.delete_disposable_user(admin_tok, uid_str))

    # Re-check leftover users & projects
    left_users = []
    for pref in ("qa_s21_", "qa_v3_"):
        st_u, _, bd_u, _ = base_qa.http_req("GET", f"/api/users/all?filter.cnt.user={pref}&page.page=1&page.size=50", token=admin_tok)
        if st_u == 200 and isinstance(bd_u, dict):
            left_users.extend(u.get("userId") for u in bd_u.get("content", []) if str(u.get("userId") or "").startswith(pref))
    st_pl, _, bd_pl, _ = base_qa.http_req("GET", "/api/v1/project/list?page.page=1&page.size=100", token=admin_tok)
    all_pnames = [pr.get("projectName") for pr in (bd_pl or {}).get("content", []) if pr.get("projectName")] if st_pl == 200 and isinstance(bd_pl, dict) else []
    left_qa_projs = [n for n in all_pnames if "qa_s21" in n or "qa_v3" in n or n == DENSE_PROJECT]

    # Compare all 6 tracked projects against pre-run snapshot
    post_snap = snapshot_all_projects(admin_tok)
    pre_p = ((doc.get("phases", {}).get("traceability") or {}).get("preRunSnapshot") or {}).get("projects", {})
    diffs = {}
    for p in base_qa.ALL_TRACKED_PROJECTS:
        b, a = pre_p.get(p, {}), post_snap["projects"].get(p, {})
        diffs[p] = {
            "beforeDefault": b.get("defaultLaunchTotal"), "afterDefault": a.get("defaultLaunchTotal"),
            "beforeDebug": b.get("debugLaunchTotal"), "afterDebug": a.get("debugLaunchTotal"),
            "filtersIdentical": b.get("filters") == a.get("filters"),
            "unchanged": (b.get("defaultLaunchTotal") == a.get("defaultLaunchTotal") and b.get("debugLaunchTotal") == a.get("debugLaunchTotal") and b.get("filters") == a.get("filters")),
        }

    # Check RP pod restarts (+0 vs baseline)
    _, rp_out, _ = base_qa.run_cmd([
        "kubectl", "get", "pods", "-n", "reportportal",
        "-o", "jsonpath={range .items[*]}{.metadata.name}|{.status.containerStatuses[0].restartCount}{\"\\n\"}{end}",
    ])
    rp_after = {}
    for ln in rp_out.splitlines():
        ps = ln.split("|")
        if len(ps) >= 2 and any(k in ps[0] for k in ("reportportal-api-", "reportportal-postgresql-0", "reportportal-uat-")):
            rp_after[ps[0]] = int(ps[1])
    rp_before = (doc.get("phases", {}).get("traceability") or {}).get("rpPodsBaseline", {})
    restarts_zero_delta = all(rp_after.get(k) == v.get("restarts") for k, v in rp_before.items())

    return {
        "executedAt": base_qa.utc_now(),
        "qiFtePocExtraSoakCleanup": soak_poc_cl,
        "qiFteDensePocDeleted": dense_del,
        "deletedLeftoverUsers": deleted_users,
        "leftoverQaUsers": left_users,
        "leftoverQaProjects": left_qa_projs,
        "projectDiffs": diffs,
        "rpRestartsAfter": rp_after,
        "rpRestartsZeroDelta": restarts_zero_delta,
        "pass": (
            dense_del.get("deleted") is True
            and len(left_users) == 0
            and len(left_qa_projs) == 0
            and all(d["unchanged"] for d in diffs.values())
            and restarts_zero_delta
        ),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Stage 2.1 Independent QA Harness (0.6.0-rc3, Zero Hardcoded Secrets)")
    parser.add_argument(
        "--phase", required=True,
        choices=["traceability", "w1", "w2", "w3-lat", "dense", "h4-cancel", "h4-rollout", "cleanup"],
    )
    args = parser.parse_args()
    doc = load_rc3()
    if args.phase == "traceability":
        res = phase_traceability()
    elif args.phase == "w1":
        res = phase_w1()
    elif args.phase == "w2":
        res = phase_w2()
    elif args.phase == "w3-lat":
        res = phase_w3_and_latency()
    elif args.phase == "dense":
        res = phase_dense()
    elif args.phase == "h4-cancel":
        res = phase_h4_cancel()
    elif args.phase == "h4-rollout":
        res = phase_h4_rollout()
    elif args.phase == "cleanup":
        res = phase_cleanup(doc)
    else:
        raise ValueError(args.phase)
    doc["phases"][args.phase] = res
    save_rc3(doc)
    print(json.dumps({"phase": args.phase, "savedTo": str(RESULTS_PATH), "pass": res.get("pass") or (res.get("aggregates", {}).get("gates") if isinstance(res, dict) else None)}, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
