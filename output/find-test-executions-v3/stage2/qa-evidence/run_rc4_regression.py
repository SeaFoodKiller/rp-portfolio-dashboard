#!/usr/bin/env python3
"""
Independent Stage 2.1 Final Release Candidate Targeted Regression Harness — rp-portfolio:0.6.0-rc4.

STRICT SECURITY & ISOLATION GUARANTEES:
- ZERO hardcoded credentials, passwords, API keys, or tokens.
  Reads RP_USER, RP_PASS, RP_OAUTH_CLIENT_ID, RP_OAUTH_CLIENT_SECRET from runtime env only.
- NEVER prints, logs, or writes passwords, Bearer tokens, JWTs, Basic headers, or raw query
  sentinels into stdout, stderr, or JSON evidence files.
- ALWAYS bypasses HTTP/HTTPS system proxies (urllib ProxyHandler({})).
- NEVER mutates active projects (clearing, risk, trading, nick_personal,
  qi-ui-stress-validation) or qi-fte-poc's launches/Saved Filter (id=48).
- Confines ALL synthetic project/launch/item/filter writes strictly to disposable project
  `qi-fte-dense-rc4`, deletes it and disposable MEMBER user(s) in teardown, and restores
  default-off Helm configuration (`values.executive.yaml`, `image.tag=0.6.0-rc4`).
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import http.client
import json
import os
import re
import secrets
import sys
import threading
import time
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

EVIDENCE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(EVIDENCE_DIR))
import run_staging_qa as base_qa

RESULTS_PATH = EVIDENCE_DIR / "staging-results-rc4.json"
DENSE_RC4_PROJECT = "qi-fte-dense-rc4"
VALUES_EXEC = "deploy/helm/rp-portfolio/values.executive.yaml"
CHART_DIR = "deploy/helm/rp-portfolio"
IMAGE_TAG = "0.6.0-rc4"
EXPECTED_DOCKER_ID = "sha256:44446c70edeca9ac15a89d68c18ab197a571599ad438dffb8d81be6d08f05668"
EXPECTED_COMMIT = "808b1e85d7fb2155b16bb751587dc47d54a1209b"


def iso_ms(ts_ms: Optional[int] = None) -> str:
    if ts_ms is None:
        d = dt.datetime.now(dt.timezone.utc)
    else:
        d = dt.datetime.fromtimestamp(ts_ms / 1000.0, tz=dt.timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def get_rp_restarts() -> Dict[str, int]:
    rc, out, _ = base_qa.run_cmd([
        "kubectl", "-n", "reportportal", "get", "pods", "-o", "json",
    ])
    res: Dict[str, int] = {}
    if rc != 0:
        return res
    try:
        pods = json.loads(out).get("items") or []
        for p in pods:
            name = (p.get("metadata") or {}).get("name", "")
            for pref in ("reportportal-api-", "reportportal-postgresql-", "reportportal-uat-"):
                if name.startswith(pref):
                    c_statuses = (p.get("status") or {}).get("containerStatuses") or []
                    res[pref.rstrip("-")] = sum(int(c.get("restartCount") or 0) for c in c_statuses)
    except Exception:
        pass
    return res


def get_running_portfolio_pod(wait_single_pod: bool = False, timeout_s: float = 30.0) -> Optional[str]:
    deadline = time.perf_counter() + (timeout_s if wait_single_pod else 0.1)
    while True:
        rc, out, _ = base_qa.run_cmd(["kubectl", "-n", "rp-portfolio", "get", "pods", "-o", "json"])
        if rc == 0:
            try:
                items = json.loads(out).get("items") or []
                active = []
                for p in items:
                    meta = p.get("metadata") or {}
                    status = p.get("status") or {}
                    name = meta.get("name", "")
                    if not name.startswith("rp-portfolio-"):
                        continue
                    if meta.get("deletionTimestamp"):
                        continue
                    c_ready = any(c.get("ready") is True for c in (status.get("containerStatuses") or []))
                    if status.get("phase") == "Running" and c_ready:
                        active.append((meta.get("creationTimestamp", ""), name))
                terminating = [
                    p for p in items
                    if (p.get("metadata") or {}).get("name", "").startswith("rp-portfolio-")
                    and (p.get("metadata") or {}).get("deletionTimestamp")
                ]
                if active and (not wait_single_pod or len(terminating) == 0):
                    active.sort()
                    return active[-1][1]
            except Exception:
                pass
        if time.perf_counter() >= deadline:
            break
        time.sleep(0.4)
    return None


def get_helm_current_rev() -> Optional[int]:
    rc, out, _ = base_qa.run_cmd(["helm", "-n", "rp-portfolio", "history", "rp-portfolio", "--max", "20", "-o", "json"])
    if rc != 0:
        return None
    try:
        arr = json.loads(out)
        if arr:
            return int(arr[-1]["revision"])
    except Exception:
        return None
    return None


def helm_upgrade_rc4(
    enabled: bool,
    allowed_projects: str = "",
    expected_anchor_projects: str = "",
    max_estimated_items: int = 8000,
    max_launches: int = 50,
    drain_heavy_ms: int = 8000,
) -> Dict[str, Any]:
    esc_allowed = allowed_projects.replace(",", "\\,")
    esc_expected = expected_anchor_projects.replace(",", "\\,")
    cmd = [
        "helm", "upgrade", "rp-portfolio", CHART_DIR,
        "-n", "rp-portfolio",
        "-f", VALUES_EXEC,
        "--set", f"image.tag={IMAGE_TAG}",
        "--set", f"search.enabled={'true' if enabled else 'false'}",
        "--set", f"search.allowedProjects={esc_allowed}",
        "--set", f"search.expectedAnchorProjects={esc_expected}",
        "--set", f"search.maxLaunches={max_launches}",
        "--set", f"search.maxEstimatedItems={max_estimated_items}",
        "--set", f"search.abortDrainHoldHeavyMs={drain_heavy_ms}",
        "--wait", "--timeout", "120s",
    ]
    t0 = time.perf_counter()
    rc, out, err = base_qa.run_cmd(cmd, timeout=135.0)
    el_s = round(time.perf_counter() - t0, 2)
    pod = get_running_portfolio_pod(wait_single_pod=True, timeout_s=35.0)
    full_s = round(time.perf_counter() - t0, 2)
    rev = get_helm_current_rev()
    return {
        "rc": rc,
        "elapsedSec": el_s,
        "fullConvergeSec": full_s,
        "helmRevision": rev,
        "pod": pod,
        "stderrTail": err.strip()[-400:] if rc != 0 else "",
    }


def wait_healthz_ok(timeout_s: float = 20.0) -> bool:
    deadline = time.perf_counter() + timeout_s
    while time.perf_counter() < deadline:
        st, _, _, _ = base_qa.http_req("GET", "/portfolio/healthz", timeout=5.0)
        if st == 200:
            return True
        time.sleep(0.25)
    return False


def count_pod_log_matches(pod: str, pattern: str) -> Tuple[int, int]:
    rc, out, _ = base_qa.run_cmd(["kubectl", "-n", "rp-portfolio", "logs", pod], timeout=15.0)
    if rc != 0:
        return -1, -1
    lines = out.splitlines()
    hits = sum(1 for ln in lines if pattern in ln)
    return len(lines), hits


def audit_pod_logs_redaction(pod: str, forbidden_tokens: List[str]) -> Dict[str, Any]:
    rc, out, _ = base_qa.run_cmd(["kubectl", "-n", "rp-portfolio", "logs", pod], timeout=15.0)
    if rc != 0:
        return {"ok": False, "lineCount": 0, "error": "kubectl logs failed"}
    lines = out.splitlines()
    jwt_re = re.compile(r"eyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}")
    bearer_re = re.compile(r"Bearer\s+[A-Za-z0-9._-]{20,}")
    jwt_hits = sum(1 for ln in lines if jwt_re.search(ln))
    bearer_hits = sum(1 for ln in lines if bearer_re.search(ln))
    custom_hits = 0
    for tok in forbidden_tokens:
        if tok:
            custom_hits += sum(1 for ln in lines if tok in ln)
    return {
        "pod": pod,
        "lineCount": len(lines),
        "jwtHits": jwt_hits,
        "bearerHits": bearer_hits,
        "forbiddenSentinelOrSecretHits": custom_hits,
        "pass": (jwt_hits == 0 and bearer_hits == 0 and custom_hits == 0),
    }


def seed_dense_rc4_project(admin_tok: str) -> Dict[str, Any]:
    """
    Create disposable project `qi-fte-dense-rc4` with 5 completed DEFAULT launches x 8 suites x 200 STEP leaves
    = 8,000 statistical leaf cases, carrying launch-only `pf.env:uat`, item-level `component:*`, `layer:*`,
    `tier:*` attributes, ERROR logs on sample FAILED items, and a valid `qi-all-default-launches` Saved Filter.
    """
    t_start = time.perf_counter()

    # Ensure clean slate if leftover exists
    st_chk, _, bd_chk, _ = base_qa.http_req("GET", f"/api/v1/project/{DENSE_RC4_PROJECT}", token=admin_tok)
    if st_chk == 200 and isinstance(bd_chk, dict) and bd_chk.get("projectId"):
        base_qa.http_req("DELETE", f"/api/v1/project/{bd_chk['projectId']}", token=admin_tok)
        time.sleep(0.5)

    st_cr, _, bd_cr, _ = base_qa.http_req(
        "POST", "/api/v1/project", token=admin_tok,
        body={"entryType": "INTERNAL", "projectName": DENSE_RC4_PROJECT},
    )
    if st_cr not in (200, 201) or not isinstance(bd_cr, dict) or not bd_cr.get("id"):
        raise RuntimeError(f"Failed to create {DENSE_RC4_PROJECT}: HTTP {st_cr}")
    project_id = int(bd_cr["id"])
    print(f"[PROVISION] Created {DENSE_RC4_PROJECT} (projectId={project_id})", flush=True)

    # Create valid anchor filter `qi-all-default-launches`
    st_flt, _, bd_flt, _ = base_qa.http_req(
        "POST", f"/api/v1/{DENSE_RC4_PROJECT}/filter", token=admin_tok,
        body={
            "name": "qi-all-default-launches",
            "type": "Launch",
            "conditions": [{"filteringField": "number", "condition": "gte", "value": "1"}],
            "orders": [{"sortingColumn": "startTime", "isAsc": False}],
        },
    )
    if st_flt not in (200, 201) or not isinstance(bd_flt, dict) or not bd_flt.get("id"):
        raise RuntimeError(f"Failed to create anchor filter on {DENSE_RC4_PROJECT}: HTTP {st_flt}")
    filter_id = int(bd_flt["id"])
    print(f"[PROVISION] Created anchor filter id={filter_id} on {DENSE_RC4_PROJECT}", flush=True)

    # Seed 5 launches x 8 suites x 200 STEP leaves = 8,000 statistical leaves
    # Per launch (1,600 leaves):
    #   - 160 FAILED (80 component:margin, 80 component:settlement)
    #   - 1,440 PASSED (component:clearing)
    #   - ALL items carry 3 item attributes (component, layer, tier) + bare tag `rc4-dense`
    #   - ZERO items carry `pf.env:uat` (launch-only!)
    #   - First 4 FAILED items in L5 (suite 0, idx 0..3) carry multi-line ERROR logs for preview verification
    base_ms = int(time.time() * 1000) - 3_600_000  # 1 hour ago
    launch_meta: List[Dict[str, Any]] = []

    def seed_one_suite(luuid: str, l_idx: int, s_idx: int, suite_start_ms: int) -> Tuple[int, int, int]:
        st_s, _, bd_s, _ = base_qa.http_req(
            "POST", f"/api/v1/{DENSE_RC4_PROJECT}/item", token=admin_tok,
            body={
                "name": f"DenseSuite_{l_idx}_{s_idx:02d}",
                "startTime": iso_ms(suite_start_ms),
                "type": "SUITE",
                "launchUuid": luuid,
                "hasStats": True,
            },
            timeout=20.0,
        )
        if st_s not in (200, 201) or not isinstance(bd_s, dict) or not bd_s.get("id"):
            raise RuntimeError(f"Suite create failed L{l_idx} S{s_idx}: HTTP {st_s}")
        suuid = bd_s["id"]
        created_leaves = 0
        failed_leaves = 0
        margin_failed = 0
        for i in range(200):
            # 20 FAILED per suite (8 suites * 20 = 160 FAILED/launch; 10 margin + 10 settlement)
            is_failed = (i < 20)
            if is_failed:
                comp = "margin" if (i < 10) else "settlement"
                layer = "api"
                tier = "p1"
                status = "FAILED"
                failed_leaves += 1
                if comp == "margin":
                    margin_failed += 1
            else:
                comp = "clearing"
                layer = "batch" if (i % 2 == 0) else "settlement-core"
                tier = "p2" if (i % 3 == 0) else "p3"
                status = "PASSED"

            t_item = suite_start_ms + (i + 1) * 5
            attrs = [
                {"key": "component", "value": comp},
                {"key": "layer", "value": layer},
                {"key": "tier", "value": tier},
                {"key": "domain", "value": "post-trade" if (i % 2 == 0) else "risk-core"},
                {"key": "instrument", "value": f"inst-{(i % 7)}"},
                {"key": "region", "value": "apac" if (i % 3 == 0) else "emea"},
                {"key": "service", "value": f"svc-{(s_idx % 4)}"},
                {"key": "owner", "value": f"squad-{(i % 5)}"},
                {"key": "suite_group", "value": f"grp-{s_idx:02d}"},
                {"key": "framework", "value": "junit5"},
                {"value": "rc4-dense"},
                {"value": "regression-leaf"},
            ]
            tcid = f"TC-RC4-L{l_idx}-S{s_idx:02d}-{i:03d}"
            st_i, _, bd_i, _ = base_qa.http_req(
                "POST", f"/api/v1/{DENSE_RC4_PROJECT}/item/{suuid}", token=admin_tok,
                body={
                    "name": f"Dense scenario {comp} S{s_idx:02d} case {i:03d}",
                    "startTime": iso_ms(t_item),
                    "type": "STEP",
                    "launchUuid": luuid,
                    "hasStats": True,
                    "testCaseId": tcid,
                    "attributes": attrs,
                },
                timeout=20.0,
            )
            if st_i not in (200, 201) or not isinstance(bd_i, dict) or not bd_i.get("id"):
                raise RuntimeError(f"Item create failed L{l_idx} S{s_idx} I{i}: HTTP {st_i}")
            iuuid = bd_i["id"]

            # Attach realistic ERROR log lines on sample FAILED items in newest suites of L5 (and L4)
            if is_failed and l_idx >= 4 and s_idx in (0, 7) and i in (0, 1, 18, 19):
                for line_no in range(3):
                    base_qa.http_req(
                        "POST", f"/api/v1/{DENSE_RC4_PROJECT}/log", token=admin_tok,
                        body={
                            "launchUuid": luuid,
                            "itemUuid": iuuid,
                            "time": iso_ms(t_item + line_no + 1),
                            "level": "ERROR" if line_no < 2 else "WARN",
                            "message": f"[RC4-LOG-{line_no}] Assertion failure in {comp} scenario {tcid}: expected=0 actual=1",
                        },
                        timeout=15.0,
                    )

            finish_body: Dict[str, Any] = {
                "endTime": iso_ms(t_item + 4),
                "status": status,
                "launchUuid": luuid,
            }
            if is_failed:
                finish_body["issue"] = {"issueType": "ti001", "comment": f"rc4 dense synthetic failure {tcid}"}
            st_f, _, _, _ = base_qa.http_req(
                "PUT", f"/api/v1/{DENSE_RC4_PROJECT}/item/{iuuid}", token=admin_tok,
                body=finish_body, timeout=20.0,
            )
            if st_f not in (200, 201):
                raise RuntimeError(f"Item finish failed L{l_idx} S{s_idx} I{i}: HTTP {st_f}")
            created_leaves += 1

        st_sf, _, _, _ = base_qa.http_req(
            "PUT", f"/api/v1/{DENSE_RC4_PROJECT}/item/{suuid}", token=admin_tok,
            body={"endTime": iso_ms(suite_start_ms + 1500), "status": "FAILED", "launchUuid": luuid},
            timeout=20.0,
        )
        if st_sf not in (200, 201):
            raise RuntimeError(f"Suite finish failed L{l_idx} S{s_idx}: HTTP {st_sf}")
        return created_leaves, failed_leaves, margin_failed

    for l_idx in range(1, 6):
        l_start_ms = base_ms + l_idx * 120_000  # 2 min spacing -> L5 is strictly newest
        st_l, _, bd_l, _ = base_qa.http_req(
            "POST", f"/api/v1/{DENSE_RC4_PROJECT}/launch", token=admin_tok,
            body={
                "name": f"dense-rc4-shared-L{l_idx}",
                "startTime": iso_ms(l_start_ms),
                "mode": "DEFAULT",
                "attributes": [
                    {"key": "pf.env", "value": "uat"},
                    {"key": "pf.stream", "value": "dense-rc4"},
                    {"key": "pf.run_type", "value": "regression"},
                ],
            },
            timeout=20.0,
        )
        if st_l not in (200, 201) or not isinstance(bd_l, dict) or not bd_l.get("id"):
            raise RuntimeError(f"Launch create failed L{l_idx}: HTTP {st_l}")
        luuid = bd_l["id"]

        # Seed 8 suites concurrently (4 workers to avoid saturating API/PG)
        l_leaves = 0
        l_failed = 0
        l_margin = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
            futs = [
                ex.submit(seed_one_suite, luuid, l_idx, s_idx, l_start_ms + s_idx * 2_000)
                for s_idx in range(8)
            ]
            for fut in concurrent.futures.as_completed(futs):
                c_l, f_l, m_l = fut.result()
                l_leaves += c_l
                l_failed += f_l
                l_margin += m_l

        st_lf, _, _, _ = base_qa.http_req(
            "PUT", f"/api/v1/{DENSE_RC4_PROJECT}/launch/{luuid}/finish", token=admin_tok,
            body={"endTime": iso_ms(l_start_ms + 25_000)}, timeout=20.0,
        )
        if st_lf not in (200, 201):
            raise RuntimeError(f"Launch finish failed L{l_idx}: HTTP {st_lf}")

        # Resolve numeric launchId & verified stats
        st_lu, _, bd_lu, _ = base_qa.http_req("GET", f"/api/v1/{DENSE_RC4_PROJECT}/launch/uuid/{luuid}", token=admin_tok)
        lid = int(bd_lu["id"]) if st_lu == 200 and isinstance(bd_lu, dict) else -1
        stat_tot = int((((bd_lu or {}).get("statistics") or {}).get("executions") or {}).get("total", 0))
        launch_meta.append({
            "index": l_idx,
            "launchId": lid,
            "name": f"dense-rc4-shared-L{l_idx}",
            "startTimeMs": l_start_ms,
            "seededLeaves": l_leaves,
            "seededFailed": l_failed,
            "seededMarginFailed": l_margin,
            "rpStatTotal": stat_tot,
        })
        print(f"[PROVISION] L{l_idx} id={lid} seeded={l_leaves} rpStatTotal={stat_tot} failed={l_failed} marginFailed={l_margin}", flush=True)

    # Brief pause for PG ANALYZE/visibility
    time.sleep(1.0)
    el = round(time.perf_counter() - t_start, 2)
    return {
        "project": DENSE_RC4_PROJECT,
        "projectId": project_id,
        "anchorFilterId": filter_id,
        "launches": launch_meta,
        "totalSeededLeaves": sum(x["seededLeaves"] for x in launch_meta),
        "totalRpStatLeaves": sum(x["rpStatTotal"] for x in launch_meta),
        "newestLaunchId": launch_meta[-1]["launchId"],
        "fromMs": base_ms - 60_000,
        "toMs": base_ms + 10 * 120_000,
        "provisionElapsedSec": el,
    }


def create_dual_member(admin_tok: str, projects: List[str]) -> Tuple[str, str]:
    suf = secrets.token_hex(4)
    login = f"qa_rc4_mem_{suf}"
    pw = f"Qa{secrets.token_hex(8)}!4m"
    clean_local = re.sub(r"[^a-zA-Z0-9]", "", login)
    st, _, _, _ = base_qa.http_req(
        "POST", "/api/users", token=admin_tok,
        body={
            "login": login,
            "password": pw,
            "fullName": f"QA RC4 {clean_local}",
            "email": f"{clean_local}@example.com",
            "accountRole": "USER",
            "projectRole": "MEMBER",
            "defaultProject": projects[0],
        },
    )
    if st not in (200, 201):
        raise RuntimeError(f"Failed creating disposable MEMBER user: HTTP {st}")
    for p in projects[1:]:
        sta, _, _, _ = base_qa.http_req(
            "PUT", f"/api/v1/project/{p}/assign", token=admin_tok,
            body={"userNames": {login: "MEMBER"}},
        )
        if sta not in (200, 201):
            raise RuntimeError(f"Failed assigning disposable MEMBER user to {p}: HTTP {sta}")
    tok = base_qa.oauth_login(login, pw)
    return login, tok


def run_healthz_probe_during_helm(helm_fn) -> Tuple[Dict[str, Any], Dict[str, Any]]:
    stop_evt = threading.Event()
    fresh_counts: Dict[str, int] = {}
    ka_counts: Dict[str, int] = {}
    sock_err_fresh = [0]
    sock_err_ka = [0]
    lock = threading.Lock()

    def fresh_worker() -> None:
        while not stop_evt.is_set():
            try:
                st, _, _, _ = base_qa.http_req("GET", "/portfolio/healthz", timeout=5.0)
                k = str(st)
                with lock:
                    fresh_counts[k] = fresh_counts.get(k, 0) + 1
            except Exception:
                with lock:
                    sock_err_fresh[0] += 1
            stop_evt.wait(0.10)

    def ka_worker() -> None:
        conn: Optional[http.client.HTTPConnection] = None
        while not stop_evt.is_set():
            try:
                if conn is None:
                    conn = http.client.HTTPConnection("rp-2607.localhost", 18080, timeout=5.0)
                conn.request("GET", "/portfolio/healthz", headers={"Connection": "keep-alive"})
                resp = conn.getresponse()
                resp.read()
                k = str(resp.status)
                if resp.getheader("Connection", "").lower() == "close":
                    conn.close()
                    conn = None
                with lock:
                    ka_counts[k] = ka_counts.get(k, 0) + 1
            except Exception:
                with lock:
                    sock_err_ka[0] += 1
                try:
                    if conn is not None:
                        conn.close()
                except Exception:
                    pass
                conn = None
            stop_evt.wait(0.10)
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass

    t1 = threading.Thread(target=fresh_worker, daemon=True)
    t2 = threading.Thread(target=ka_worker, daemon=True)
    t1.start()
    t2.start()
    time.sleep(0.4)
    helm_res = helm_fn()
    time.sleep(0.5)
    stop_evt.set()
    t1.join(timeout=10.0)
    t2.join(timeout=10.0)

    probe_summary = {
        "freshHealthz": fresh_counts,
        "keepAliveHealthz": ka_counts,
        "freshSocketErrors": sock_err_fresh[0],
        "keepAliveSocketErrors": sock_err_ka[0],
        "zero503": fresh_counts.get("503", 0) == 0 and ka_counts.get("503", 0) == 0,
        "zero504": fresh_counts.get("504", 0) == 0 and ka_counts.get("504", 0) == 0,
        "zeroSocketErrors": sock_err_fresh[0] == 0 and sock_err_ka[0] == 0,
    }
    probe_summary["pass"] = (
        helm_res["rc"] == 0
        and probe_summary["zero503"]
        and probe_summary["zero504"]
        and probe_summary["zeroSocketErrors"]
        and fresh_counts.get("200", 0) > 0
        and ka_counts.get("200", 0) > 0
    )
    return helm_res, probe_summary


def check_page1_to_page2_and_preview(
    project: str,
    token: str,
    raw_query: str,
    label: str,
) -> Dict[str, Any]:
    st1, _, b1, ms1 = base_qa.http_req("GET", f"/portfolio/api/projects/{project}/executions/search", token=token, raw_query=raw_query, timeout=20.0)
    if st1 != 200 or not isinstance(b1, dict):
        return {"label": label, "pass": False, "page1Status": st1, "page1Ms": ms1}
    items1 = b1.get("items") or []
    pag1 = b1.get("pagination") or {}
    cov1 = b1.get("coverage") or {}
    keys1 = [(int(r["launchId"]), int(r["itemId"])) for r in items1]
    cur1 = pag1.get("nextCursor")

    page2_info: Dict[str, Any] = {"skipped": True}
    dup_across = 0
    order_ok = True
    if pag1.get("hasNext") and cur1:
        st2, _, b2, ms2 = base_qa.http_req(
            "GET", f"/portfolio/api/projects/{project}/executions/search", token=token,
            raw_query=f"{raw_query}&cursor={urllib.parse.quote(cur1)}", timeout=20.0,
        )
        items2 = (b2 or {}).get("items") or [] if isinstance(b2, dict) else []
        keys2 = [(int(r["launchId"]), int(r["itemId"])) for r in items2]
        dup_across = len(set(keys1) & set(keys2))
        all_rows = items1 + items2
        def _ts_key(row: Dict[str, Any]) -> Tuple[float, int]:
            st_s = str(row.get("startTime") or "")
            try:
                t_val = dt.datetime.fromisoformat(st_s.replace("Z", "+00:00")).timestamp()
            except Exception:
                t_val = 0.0
            return (t_val, int(row.get("itemId") or 0))
        for a, b in zip(all_rows, all_rows[1:]):
            if _ts_key(a) < _ts_key(b):
                order_ok = False
                break
        page2_info = {
            "skipped": False,
            "status": st2,
            "ms": ms2,
            "itemCount": len(items2),
            "duplicatesAcrossP1P2": dup_across,
            "monotonicOrder": order_ok,
        }

    # Evidence preview on first returned row
    preview_info: Dict[str, Any] = {"skipped": True}
    if items1:
        row0 = items1[0]
        lid0, iid0 = int(row0["launchId"]), int(row0["itemId"])
        ste, _, bde, mse = base_qa.http_req(
            "GET", f"/portfolio/api/projects/{project}/items/{iid0}/evidence?launchId={lid0}&mode=search_preview",
            token=token, timeout=15.0,
        )
        if ste == 200 and isinstance(bde, dict):
            ev_item = bde.get("item") or {}
            logs = bde.get("logs") or []
            native_url = bde.get("nativeItemUrl")
            native_launch_url = bde.get("nativeLaunchUrl")
            preview_info = {
                "skipped": False,
                "status": ste,
                "ms": mse,
                "physicalKey": bde.get("physicalKey"),
                "exactLaunchIdMatch": int(bde.get("launchId") or -1) == lid0,
                "exactItemIdMatch": int(ev_item.get("itemId") or -1) == iid0,
                "logsStatus": bde.get("logsStatus"),
                "logsLimitApplied": bde.get("logsLimitApplied"),
                "logsCount": len(logs) if isinstance(logs, list) else None,
                "hasNativeItemUrl": bool(native_url and isinstance(native_url, str) and "/launches/" in native_url),
                "hasNativeLaunchUrl": bool(native_launch_url and isinstance(native_launch_url, str) and "/launches/" in native_launch_url),
                "baselineLaunchIdIsNull": bde.get("baselineLaunchId") is None,
            }
        else:
            preview_info = {"skipped": False, "status": ste, "ms": mse}

    passed = (
        st1 == 200
        and len(items1) > 0
        and (page2_info.get("skipped") or (page2_info.get("status") == 200 and dup_across == 0 and order_ok))
        and (not preview_info.get("skipped") and preview_info.get("status") == 200 and preview_info.get("exactLaunchIdMatch") and preview_info.get("exactItemIdMatch") and preview_info.get("hasNativeItemUrl"))
    )
    return {
        "label": label,
        "executionMode": b1.get("executionMode"),
        "coveredLaunchCount": cov1.get("coveredLaunchCount"),
        "candidateLaunchCount": cov1.get("candidateLaunchCount"),
        "estimatedCoveredItems": cov1.get("estimatedCoveredItems"),
        "page1Status": st1,
        "page1Ms": ms1,
        "page1Items": len(items1),
        "totalAccuracy": pag1.get("totalAccuracy"),
        "page2": page2_info,
        "preview": preview_info,
        "pass": passed,
    }


def main() -> int:
    results: Dict[str, Any] = {
        "schema": "qi-fte-v3-stage2.1-qa-results-rc4/1.0",
        "executedAt": base_qa.utc_now(),
        "candidateCommit": EXPECTED_COMMIT,
        "imageTag": IMAGE_TAG,
        "expectedDockerId": EXPECTED_DOCKER_ID,
        "sanitizationNote": "Zero passwords, Bearer tokens, JWTs, Basic headers, or raw sentinel strings stored.",
        "checks": {},
    }

    _, admin_tok = base_qa.get_admin_token()
    rp_pass_env = os.environ.get("RP_PASS", "")
    sentinel = f"RC4_REDACT_CHECK_{secrets.token_hex(8)}"  # Strictly in-memory; NEVER written or printed!

    # 1. Pre-flight snapshot
    print("[STEP 1] Taking pre-flight cluster & project snapshots...", flush=True)
    pre_projects = base_qa.snapshot_projects(admin_tok)
    pre_restarts = get_rp_restarts()
    initial_pod = get_running_portfolio_pod()
    initial_rev = get_helm_current_rev()
    results["preFlight"] = {
        "initialHelmRev": initial_rev,
        "initialPod": initial_pod,
        "projects": pre_projects["projects"],
        "rpRestarts": pre_restarts,
    }
    print(f"[STEP 1] Initial pod={initial_pod} rev={initial_rev} qi-fte-poc={pre_projects['projects']['qi-fte-poc']}", flush=True)

    dense_info: Optional[Dict[str, Any]] = None
    mem_login: Optional[str] = None
    enabled_pod_for_logs: Optional[str] = None
    restored_default_off = False

    try:
        # 2. Provision disposable project `qi-fte-dense-rc4` + disposable non-admin MEMBER
        print("[STEP 2] Provisioning disposable qi-fte-dense-rc4 (5 x 1,600 = 8,000 leaves)...", flush=True)
        dense_info = seed_dense_rc4_project(admin_tok)
        results["provision"] = {
            "project": dense_info["project"],
            "projectId": dense_info["projectId"],
            "anchorFilterId": dense_info["anchorFilterId"],
            "totalSeededLeaves": dense_info["totalSeededLeaves"],
            "totalRpStatLeaves": dense_info["totalRpStatLeaves"],
            "launchCount": len(dense_info["launches"]),
            "newestLaunchId": dense_info["newestLaunchId"],
            "provisionElapsedSec": dense_info["provisionElapsedSec"],
            "pass": dense_info["totalSeededLeaves"] == 8000 and dense_info["totalRpStatLeaves"] == 8000,
        }
        mem_login, mem_tok = create_dual_member(admin_tok, [DENSE_RC4_PROJECT, "qi-fte-poc"])
        results["provision"]["disposableMemberCreated"] = True
        print(f"[STEP 2] Provisioned 8,000 leaves in {dense_info['provisionElapsedSec']}s + disposable MEMBER user", flush=True)

        # 3. Temporarily enable search ONLY on qi-fte-poc,qi-fte-dense-rc4
        print("[STEP 3] Enabling search ONLY on qi-fte-poc,qi-fte-dense-rc4...", flush=True)
        en_res = helm_upgrade_rc4(
            enabled=True,
            allowed_projects=f"qi-fte-poc,{DENSE_RC4_PROJECT}",
            expected_anchor_projects=f"qi-fte-poc,{DENSE_RC4_PROJECT}",
            max_estimated_items=8000,
        )
        wait_healthz_ok()
        enabled_pod_for_logs = en_res["pod"]
        results["enableSearchStep"] = en_res
        print(f"[STEP 3] Enabled on pod={en_res['pod']} rev={en_res['helmRevision']} ({en_res['elapsedSec']}s)", flush=True)

        # 4. CHECK A — DEF-QA-S21-001 Live Reproduction & Fix Verification
        print("[CHECK A] Running DEF-QA-S21-001 dense 5L=8,000 launch-attr-as-iattr check...", flush=True)
        f_ms, t_ms = dense_info["fromMs"], dense_info["toMs"]
        _, drain_before = count_pod_log_matches(enabled_pod_for_logs, "search_slot_drain_hold")
        qa_qs = f"iattr=pf.env:uat&fromMs={f_ms}&toMs={t_ms}&pageSize=50"
        st_a1, _, bd_a1, ms_a1 = base_qa.http_req(
            "GET", f"/portfolio/api/projects/{DENSE_RC4_PROJECT}/executions/search",
            token=mem_tok, raw_query=qa_qs, timeout=25.0,
        )
        _, drain_after_a1 = count_pod_log_matches(enabled_pod_for_logs, "search_slot_drain_hold")

        pag_a1 = (bd_a1 or {}).get("pagination") or {} if isinstance(bd_a1, dict) else {}
        cov_a1 = (bd_a1 or {}).get("coverage") or {} if isinstance(bd_a1, dict) else {}
        anc_a1 = cov_a1.get("anchorValidation") or {}
        warn_a1 = (bd_a1 or {}).get("warnings") or [] if isinstance(bd_a1, dict) else []
        warn_codes_a1 = [w.get("code") if isinstance(w, dict) else str(w) for w in warn_a1]
        trunc_a1 = cov_a1.get("truncationReasons") or []
        items_a1 = (bd_a1 or {}).get("items") or [] if isinstance(bd_a1, dict) else []
        cur_a1 = pag_a1.get("nextCursor")

        # Continuation Request 2 with nextCursor
        a2_info: Dict[str, Any] = {"skipped": True}
        if st_a1 == 200 and cur_a1:
            st_a2, _, bd_a2, ms_a2 = base_qa.http_req(
                "GET", f"/portfolio/api/projects/{DENSE_RC4_PROJECT}/executions/search",
                token=mem_tok, raw_query=f"{qa_qs}&cursor={urllib.parse.quote(cur_a1)}", timeout=25.0,
            )
            _, drain_after_a2 = count_pod_log_matches(enabled_pod_for_logs, "search_slot_drain_hold")
            pag_a2 = (bd_a2 or {}).get("pagination") or {} if isinstance(bd_a2, dict) else {}
            cov_a2 = (bd_a2 or {}).get("coverage") or {} if isinstance(bd_a2, dict) else {}
            anc_a2 = cov_a2.get("anchorValidation") or {}
            warn_a2 = (bd_a2 or {}).get("warnings") or [] if isinstance(bd_a2, dict) else []
            warn_codes_a2 = [w.get("code") if isinstance(w, dict) else str(w) for w in warn_a2]
            a2_info = {
                "skipped": False,
                "status": st_a2,
                "elapsedMs": ms_a2,
                "itemCount": len((bd_a2 or {}).get("items") or []) if isinstance(bd_a2, dict) else None,
                "totalAccuracy": pag_a2.get("totalAccuracy"),
                "hasNext": pag_a2.get("hasNext"),
                "hasValidNextCursor": bool(pag_a2.get("nextCursor")),
                "truncationReasons": cov_a2.get("truncationReasons"),
                "warningCodes": warn_codes_a2,
                "postChecked": anc_a2.get("postChecked"),
                "newDrainHoldEvents": max(0, drain_after_a2 - drain_after_a1),
                "pass": st_a2 == 200 and len((bd_a2 or {}).get("items") or []) == 0 and ms_a2 < 12000.0 and (drain_after_a2 - drain_after_a1) == 0,
            }
        else:
            drain_after_a2 = drain_after_a1

        # Also test exact rc3 combined shape `lattr=pf.env:uat&iattr=pf.env:uat`
        qa_qs_comb = f"lattr=pf.env:uat&iattr=pf.env:uat&fromMs={f_ms}&toMs={t_ms}&pageSize=50"
        st_ac, _, bd_ac, ms_ac = base_qa.http_req(
            "GET", f"/portfolio/api/projects/{DENSE_RC4_PROJECT}/executions/search",
            token=mem_tok, raw_query=qa_qs_comb, timeout=25.0,
        )
        _, drain_after_ac = count_pod_log_matches(enabled_pod_for_logs, "search_slot_drain_hold")
        pag_ac = (bd_ac or {}).get("pagination") or {} if isinstance(bd_ac, dict) else {}
        cov_ac = (bd_ac or {}).get("coverage") or {} if isinstance(bd_ac, dict) else {}
        anc_ac = cov_ac.get("anchorValidation") or {}
        warn_ac = (bd_ac or {}).get("warnings") or [] if isinstance(bd_ac, dict) else []
        warn_codes_ac = [w.get("code") if isinstance(w, dict) else str(w) for w in warn_ac]

        check_a = {
            "request1_iattrOnly": {
                "status": st_a1,
                "elapsedMs": ms_a1,
                "itemCount": len(items_a1),
                "totalAccuracy": pag_a1.get("totalAccuracy"),
                "coveredLaunchCount": cov_a1.get("coveredLaunchCount"),
                "estimatedCoveredItems": cov_a1.get("estimatedCoveredItems"),
                "truncationReasons": trunc_a1,
                "warningCodes": warn_codes_a1,
                "postChecked": anc_a1.get("postChecked"),
                "hasNext": pag_a1.get("hasNext"),
                "hasValidNextCursor": bool(cur_a1),
                "newDrainHoldEvents": max(0, drain_after_a1 - drain_before),
                "deadlineExceededTriggered": "deadline_exceeded" in trunc_a1,
                "scanBudgetExceededTriggered": "scan_budget_exceeded" in trunc_a1,
            },
            "request2_continuation": a2_info,
            "request3_lattrPlusIattr": {
                "status": st_ac,
                "elapsedMs": ms_ac,
                "itemCount": len((bd_ac or {}).get("items") or []) if isinstance(bd_ac, dict) else None,
                "totalAccuracy": pag_ac.get("totalAccuracy"),
                "truncationReasons": cov_ac.get("truncationReasons"),
                "warningCodes": warn_codes_ac,
                "postChecked": anc_ac.get("postChecked"),
                "hasNext": pag_ac.get("hasNext"),
                "newDrainHoldEvents": max(0, drain_after_ac - drain_after_a2),
            },
        }
        check_a["pass"] = (
            st_a1 == 200
            and len(items_a1) == 0
            and pag_a1.get("totalAccuracy") == "partial_coverage"
            and ("deadline_exceeded" in trunc_a1)
            and ("empty_slice_more_available" in warn_codes_a1)
            and (anc_a1.get("postChecked") is True)
            and (pag_a1.get("hasNext") is True)
            and bool(cur_a1)
            and ms_a1 < 12000.0
            and (drain_after_a1 - drain_before) == 0
            and a2_info.get("pass") is True
            and st_ac == 200
            and (drain_after_ac - drain_after_a2) == 0
        )
        results["checks"]["checkA_defQaS21001"] = check_a
        print(f"[CHECK A] req1={st_a1} ({ms_a1}ms) trunc={trunc_a1} warnCodes={warn_codes_a1} postChecked={anc_a1.get('postChecked')} drainNew={drain_after_a1-drain_before} | req2={a2_info.get('status')} ({a2_info.get('elapsedMs')}ms) | req3={st_ac} ({ms_ac}ms) trunc3={cov_ac.get('truncationReasons')} | pass={check_a['pass']}", flush=True)

        # Live log redaction probe while search is enabled (strictly in-memory sentinel)
        base_qa.http_req(
            "GET", f"/portfolio/api/projects/{DENSE_RC4_PROJECT}/executions/search",
            token=mem_tok, raw_query=f"scenarioName={urllib.parse.quote(sentinel)}&fromMs={f_ms}&toMs={t_ms}&pageSize=25",
            timeout=15.0,
        )
        results["checks"]["logRedactionEnabledPod"] = audit_pod_logs_redaction(
            enabled_pod_for_logs, [sentinel, rp_pass_env, admin_tok, mem_tok],
        )

        # 5. CHECK B — Dense & Tier-L Correctness + Physical Identity + Evidence Preview
        print("[CHECK B] Running Dense & Tier-L reconciliation, paging, and preview checks...", flush=True)
        leaf_cache: Dict[Tuple[str, int], List[Dict[str, Any]]] = {}
        dense_recon_failed = base_qa.reconcile_query(
            "RC4_DENSE_failed_5L_8k", DENSE_RC4_PROJECT, mem_tok, admin_tok,
            {"status": "FAILED", "pageSize": 100}, [], [], f_ms, t_ms, "strategy_a_plus", 5, leaf_cache,
        )
        dense_recon_lattr_iattr = base_qa.reconcile_query(
            "RC4_DENSE_lattr_iattr_5L_8k", DENSE_RC4_PROJECT, mem_tok, admin_tok,
            {"status": "FAILED", "pageSize": 100}, ["pf.env:uat"], ["component:margin"], f_ms, t_ms, "strategy_a_plus", 5, leaf_cache,
        )
        dense_p1p2_prev = check_page1_to_page2_and_preview(
            DENSE_RC4_PROJECT, mem_tok, f"status=FAILED&fromMs={f_ms}&toMs={t_ms}&pageSize=50", "RC4_DENSE_p1p2_preview",
        )

        # Tier-L qi-fte-poc (100% read-only!)
        st_ql, _, bd_ql, _ = base_qa.http_req(
            "GET", "/api/v1/qi-fte-poc/launch?page.page=1&page.size=5&page.sort=startTime,DESC", token=admin_tok,
        )
        q_latest_ms = base_qa.parse_rp_start_ms((bd_ql["content"][0])["startTime"]) + 60_000
        q_from_ms = q_latest_ms - 80 * 86_400_000
        # Discover a real lattr & iattr on qi-fte-poc without hardcoding assumptions
        st_qi, _, bd_qi, _ = base_qa.http_req(
            "GET", f"/api/v1/qi-fte-poc/item?filter.eq.launchId={bd_ql['content'][0]['id']}&filter.eq.hasStats=true&filter.eq.hasChildren=false&filter.eq.statistics$executions$total=1&page.size=20",
            token=admin_tok,
        )
        q_env = next((a["value"] for a in (bd_ql["content"][0].get("attributes") or []) if a.get("key") == "pf.env"), "sit")
        q_iattr = None
        for it in (bd_qi or {}).get("content", []):
            for a in (it.get("attributes") or []):
                k, v = a.get("key"), a.get("value")
                if k and v and not k.startswith("pf.seed_") and not k.startswith("seed_"):
                    q_iattr = f"{k}:{v}"
                    break
            if q_iattr:
                break
        q_iattr = q_iattr or "component:margin"

        poc_failed_check = check_page1_to_page2_and_preview(
            "qi-fte-poc", mem_tok, f"status=FAILED&fromMs={q_from_ms}&toMs={q_latest_ms}&pageSize=50", "RC4_POC_50L_failed_p1p2_preview",
        )
        poc_lattr_iattr_check = check_page1_to_page2_and_preview(
            "qi-fte-poc", mem_tok,
            f"lattr=pf.env:{urllib.parse.quote(q_env)}&iattr={urllib.parse.quote(q_iattr)}&fromMs={q_from_ms}&toMs={q_latest_ms}&pageSize=50",
            "RC4_POC_50L_lattr_iattr_p1p2_preview",
        )
        check_b = {
            "denseReconFailed": dense_recon_failed,
            "denseReconLattrIattr": dense_recon_lattr_iattr,
            "densePagingAndPreview": dense_p1p2_prev,
            "tierLPocFailed": poc_failed_check,
            "tierLPocLattrIattr": poc_lattr_iattr_check,
            "pass": (
                dense_recon_failed.get("pass") is True
                and dense_recon_failed.get("oracleCount") == 800
                and dense_recon_lattr_iattr.get("pass") is True
                and dense_recon_lattr_iattr.get("oracleCount") == 400
                and dense_p1p2_prev.get("pass") is True
                and (dense_p1p2_prev.get("preview") or {}).get("logsCount", 0) >= 1
                and poc_failed_check.get("pass") is True
                and poc_failed_check.get("coveredLaunchCount") == 50
                and poc_lattr_iattr_check.get("pass") is True
            ),
        }
        results["checks"]["checkB_correctnessAndPreview"] = check_b
        print(
            f"[CHECK B] denseFailed={dense_recon_failed.get('sutCount')}/{dense_recon_failed.get('oracleCount')} "
            f"denseLattrIattr={dense_recon_lattr_iattr.get('sutCount')}/{dense_recon_lattr_iattr.get('oracleCount')} "
            f"denseLogs={(dense_p1p2_prev.get('preview') or {}).get('logsCount')} "
            f"poc50L={poc_failed_check.get('coveredLaunchCount')}L pass={check_b['pass']}",
            flush=True,
        )

        # 6. CHECK C — Single-Launch > maxEstimatedItems Exception Live Verification
        print("[CHECK C] Setting search.maxEstimatedItems=1000 to verify single-launch exception...", flush=True)
        c_up = helm_upgrade_rc4(
            enabled=True,
            allowed_projects=f"qi-fte-poc,{DENSE_RC4_PROJECT}",
            expected_anchor_projects=f"qi-fte-poc,{DENSE_RC4_PROJECT}",
            max_estimated_items=1000,
        )
        wait_healthz_ok()
        c_qs = f"status=FAILED&fromMs={f_ms}&toMs={t_ms}&pageSize=100"
        all_c_rows: List[Dict[str, Any]] = []
        st_c1, _, bd_c1, ms_c1 = base_qa.http_req(
            "GET", f"/portfolio/api/projects/{DENSE_RC4_PROJECT}/executions/search",
            token=mem_tok, raw_query=c_qs, timeout=20.0,
        )
        cov_c = (bd_c1 or {}).get("coverage") or {} if isinstance(bd_c1, dict) else {}
        pag_c = (bd_c1 or {}).get("pagination") or {} if isinstance(bd_c1, dict) else {}
        if st_c1 == 200 and isinstance(bd_c1, dict):
            all_c_rows.extend(bd_c1.get("items") or [])
            cur_c = pag_c.get("nextCursor")
            pages = 1
            while cur_c and pages < 10:
                stc, _, bdc, _ = base_qa.http_req(
                    "GET", f"/portfolio/api/projects/{DENSE_RC4_PROJECT}/executions/search",
                    token=mem_tok, raw_query=f"{c_qs}&cursor={urllib.parse.quote(cur_c)}", timeout=20.0,
                )
                if stc != 200 or not isinstance(bdc, dict):
                    break
                all_c_rows.extend(bdc.get("items") or [])
                cur_c = ((bdc.get("pagination") or {}).get("nextCursor"))
                pages += 1
        distinct_lids = sorted({int(r["launchId"]) for r in all_c_rows})
        newest_lid = int(dense_info["newestLaunchId"])
        check_c = {
            "helmUpgrade": c_up,
            "status": st_c1,
            "elapsedMs": ms_c1,
            "candidateLaunchCount": cov_c.get("candidateLaunchCount"),
            "coveredLaunchCount": cov_c.get("coveredLaunchCount"),
            "estimatedCoveredItems": cov_c.get("estimatedCoveredItems"),
            "maxEstimatedItems": cov_c.get("maxEstimatedItems"),
            "itemBudgetTrimmedCount": cov_c.get("itemBudgetTrimmedCount"),
            "truncationReasons": cov_c.get("truncationReasons"),
            "totalAccuracy": pag_c.get("totalAccuracy"),
            "totalReturnedFailedRows": len(all_c_rows),
            "distinctLaunchIdsReturned": distinct_lids,
            "expectedNewestLaunchId": newest_lid,
            "strictlySingleNewestLaunch": distinct_lids == [newest_lid],
            "pass": (
                c_up["rc"] == 0
                and st_c1 == 200
                and cov_c.get("candidateLaunchCount") == 5
                and cov_c.get("coveredLaunchCount") == 1
                and cov_c.get("estimatedCoveredItems") == 1600
                and cov_c.get("maxEstimatedItems") == 1000
                and cov_c.get("itemBudgetTrimmedCount") == 4
                and "estimated_item_budget_exceeded" in (cov_c.get("truncationReasons") or [])
                and distinct_lids == [newest_lid]
                and len(all_c_rows) == 160
            ),
        }
        results["checks"]["checkC_singleLaunchOverBudget"] = check_c
        print(
            f"[CHECK C] status={st_c1} covered={cov_c.get('coveredLaunchCount')}/{cov_c.get('candidateLaunchCount')} "
            f"est={cov_c.get('estimatedCoveredItems')}/{cov_c.get('maxEstimatedItems')} "
            f"trimmed={cov_c.get('itemBudgetTrimmedCount')} rows={len(all_c_rows)} lids={distinct_lids} pass={check_c['pass']}",
            flush=True,
        )

    finally:
        # 7. CHECK D — Restore Default-Off + Zero-504 Kill Switch + V1.1 Non-Regression + Cleanup + Log Redaction
        print("[CHECK D] Restoring default-off while probing /portfolio/healthz...", flush=True)
        restore_res, probe_res = run_healthz_probe_during_helm(
            lambda: helm_upgrade_rc4(
                enabled=False,
                allowed_projects="",
                expected_anchor_projects="",
                max_estimated_items=8000,
            )
        )
        restored_default_off = (restore_res["rc"] == 0)
        wait_healthz_ok()
        final_pod = restore_res["pod"]
        final_rev = restore_res["helmRevision"]

        # Verify kill-switch 404, unauth 401, features.crossLaunchSearchEnabled=false, V1.1 overview 200
        st_ks, hdr_ks, bd_ks, ms_ks = base_qa.http_req(
            "GET", "/portfolio/api/projects/qi-fte-poc/executions/search",
            token=admin_tok, raw_query="status=FAILED&window=14d&windowExplicit=true",
        )
        cc_ks = hdr_ks.get("cache-control") or hdr_ks.get("Cache-Control") or ""
        st_unauth, _, _, _ = base_qa.http_req(
            "GET", "/portfolio/api/projects/qi-fte-poc/executions/search",
            token=None, raw_query="status=FAILED&window=14d&windowExplicit=true",
        )
        st_pov, _, bd_pov, ms_pov = base_qa.http_req("GET", "/portfolio/api/projects/qi-fte-poc/overview", token=admin_tok)
        st_ov, _, bd_ov, ms_ov = base_qa.http_req("GET", "/portfolio/api/overview", token=admin_tok)
        st_cl, _, bd_cl, ms_cl = base_qa.http_req("GET", "/portfolio/api/projects/clearing/overview", token=admin_tok)

        feat_poc = ((bd_pov or {}).get("features") or {}).get("crossLaunchSearchEnabled") if isinstance(bd_pov, dict) else None
        feat_cl = ((bd_cl or {}).get("features") or {}).get("crossLaunchSearchEnabled") if isinstance(bd_cl, dict) else None

        # Cleanup disposable project & user(s)
        print("[CLEANUP] Deleting disposable project qi-fte-dense-rc4 and disposable MEMBER user...", flush=True)
        del_proj_st = None
        verify_404_st = None
        if dense_info and dense_info.get("projectId"):
            del_proj_st, _, _, _ = base_qa.http_req("DELETE", f"/api/v1/project/{dense_info['projectId']}", token=admin_tok)
            time.sleep(0.5)
            verify_404_st, _, _, _ = base_qa.http_req("GET", f"/api/v1/project/{DENSE_RC4_PROJECT}", token=admin_tok)

        del_user_ok = False
        if mem_login:
            base_qa.delete_disposable_user(admin_tok, mem_login)
            # Confirm no qa_rc4_* users remain
            stu, _, bdu, _ = base_qa.http_req("GET", "/api/users/all?filter.cnt.user=qa_rc4_&page.size=20", token=admin_tok)
            rem_users = [u.get("userId") for u in ((bdu or {}).get("content") or []) if str(u.get("userId") or "").startswith("qa_rc4_")] if stu == 200 and isinstance(bdu, dict) else []
            del_user_ok = (len(rem_users) == 0)
        else:
            rem_users = []
            del_user_ok = True

        # Post-run snapshot & project parity
        post_projects = base_qa.snapshot_projects(admin_tok)
        post_restarts = get_rp_restarts()
        project_diffs = {}
        for pname, pval in pre_projects["projects"].items():
            if post_projects["projects"].get(pname) != pval:
                project_diffs[pname] = {"before": pval, "after": post_projects["projects"].get(pname)}
        restart_deltas = {
            k: (post_restarts.get(k, 0) - pre_restarts.get(k, 0))
            for k in pre_restarts
        }

        # Log redaction on final default-off pod
        final_log_audit = audit_pod_logs_redaction(
            final_pod, [sentinel, rp_pass_env, admin_tok],
        ) if final_pod else {"pass": False}

        check_d = {
            "restoreDefaultOffHelm": restore_res,
            "healthzProbeDuringRestore": probe_res,
            "killSwitchAuthSearch": {
                "status": st_ks,
                "ms": ms_ks,
                "error": (bd_ks or {}).get("error") if isinstance(bd_ks, dict) else None,
                "cacheControl": cc_ks,
                "pass": (
                    st_ks == 404
                    and isinstance(bd_ks, dict) and bd_ks.get("error") == "search_feature_disabled"
                    and "private" in cc_ks.lower() and "no-store" in cc_ks.lower()
                ),
            },
            "unauthSearchStatus": st_unauth,
            "v11NonRegression": {
                "overviewStatus": st_ov,
                "overviewMs": ms_ov,
                "overviewStreamCount": len((bd_ov or {}).get("streams") or []) if isinstance(bd_ov, dict) else None,
                "clearingOverviewStatus": st_cl,
                "clearingOverviewMs": ms_cl,
                "clearingCrossLaunchSearchEnabled": feat_cl,
                "pocOverviewStatus": st_pov,
                "pocOverviewMs": ms_pov,
                "pocCrossLaunchSearchEnabled": feat_poc,
                "pass": (st_ov == 200 and st_cl == 200 and st_pov == 200 and feat_cl is False and feat_poc is False),
            },
            "cleanup": {
                "deleteDenseProjectStatus": del_proj_st,
                "verifyDenseProjectGoneStatus": verify_404_st,
                "remainingQaRc4Users": rem_users,
                "disposableUsersCleaned": del_user_ok,
                "preservedProjectsUnchanged": len(project_diffs) == 0,
                "projectDiffs": project_diffs,
                "rpRestartDeltas": restart_deltas,
                "zeroNewRpRestarts": all(v == 0 for v in restart_deltas.values()),
                "pass": (
                    del_proj_st in (200, 204)
                    and verify_404_st == 404
                    and del_user_ok
                    and len(project_diffs) == 0
                    and all(v == 0 for v in restart_deltas.values())
                ),
            },
            "finalPodLogRedaction": final_log_audit,
        }
        check_d["pass"] = (
            restored_default_off
            and probe_res["pass"]
            and check_d["killSwitchAuthSearch"]["pass"]
            and st_unauth == 401
            and check_d["v11NonRegression"]["pass"]
            and check_d["cleanup"]["pass"]
            and final_log_audit.get("pass") is True
        )
        results["checks"]["checkD_defaultOffCleanupAndV11"] = check_d
        results["finalState"] = {
            "helmRevision": final_rev,
            "pod": final_pod,
            "defaultOffRestored": restored_default_off,
            "projects": post_projects["projects"],
            "rpRestarts": post_restarts,
        }
        print(
            f"[CHECK D] finalRev={final_rev} finalPod={final_pod} probePass={probe_res['pass']} "
            f"ks={st_ks} unauth={st_unauth} v11Pass={check_d['v11NonRegression']['pass']} "
            f"cleanupPass={check_d['cleanup']['pass']} logPass={final_log_audit.get('pass')} overall={check_d['pass']}",
            flush=True,
        )

    all_pass = all(
        bool((results["checks"].get(k) or {}).get("pass"))
        for k in (
            "checkA_defQaS21001",
            "logRedactionEnabledPod",
            "checkB_correctnessAndPreview",
            "checkC_singleLaunchOverBudget",
            "checkD_defaultOffCleanupAndV11",
        )
    )
    results["overallPass"] = all_pass
    results["completedAt"] = base_qa.utc_now()
    RESULTS_PATH.write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] Saved {RESULTS_PATH} | overallPass={all_pass}", flush=True)
    return 0 if all_pass else 1


if __name__ == "__main__":
    sys.exit(main())
