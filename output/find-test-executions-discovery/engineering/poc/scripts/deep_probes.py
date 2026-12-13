#!/usr/bin/env python3
"""
Empirical Deep Probes P1–P5 (plus LFLT-02 & QRY-06 edge cases) on `qi-fte-poc`.

Safety invariants:
- Targets `qi-fte-poc` ONLY (hard-refuses protected projects).
- Creates ONLY `poc-fte-probe-*` Saved Filters and cleans them all up in `finally`.
- Cleans up any temporary P5 ingestion probe launches in `finally`.
- Zero embedded or logged credentials.
"""

from __future__ import annotations

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import http.client
import json
import math
import os
import sys
import threading
import time
import urllib.parse
import uuid
from typing import Any, Dict, List, Optional, Tuple

PROTECTED_PROJECTS = frozenset({
    "clearing", "risk", "trading", "nick_personal",
    "qi-ui-stress-validation", "superadmin_personal", "default_personal",
})
ALLOWED_PROJECT = "qi-fte-poc"
_TLS = threading.local()


def parse_origin(origin: str) -> Tuple[str, str, int]:
    p = urllib.parse.urlparse(origin)
    return p.scheme, p.hostname or "rp-2607.localhost", p.port or (443 if p.scheme == "https" else 80)


def make_conn(scheme: str, host: str, port: int, timeout: float = 30.0) -> http.client.HTTPConnection:
    return http.client.HTTPSConnection(host, port, timeout=timeout) if scheme == "https" else http.client.HTTPConnection(host, port, timeout=timeout)


def get_conn(scheme: str, host: str, port: int, timeout: float = 30.0) -> http.client.HTTPConnection:
    c = getattr(_TLS, "conn", None)
    if c is None:
        c = make_conn(scheme, host, port, timeout)
        _TLS.conn = c
    return c


def reset_conn() -> None:
    c = getattr(_TLS, "conn", None)
    if c is not None:
        try:
            c.close()
        except Exception:
            pass
        _TLS.conn = None


def resolve_token(scheme: str, host: str, port: int) -> str:
    api_key = os.environ.get("RP_API_KEY", "").strip()
    if api_key:
        return api_key
    user, pw = os.environ.get("RP_USER", "").strip(), os.environ.get("RP_PASS", "")
    if not user or not pw:
        raise RuntimeError("Set RP_API_KEY or both RP_USER and RP_PASS in environment variables.")
    conn = make_conn(scheme, host, port, 15.0)
    try:
        basic = base64.b64encode(b"ui:uiman").decode("ascii")
        body = urllib.parse.urlencode({"grant_type": "password", "username": user, "password": pw})
        conn.request("POST", "/uat/sso/oauth/token", body=body, headers={
            "Authorization": f"Basic {basic}",
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
        })
        r = conn.getresponse()
        raw = r.read().decode("utf-8", errors="replace")
        if r.status != 200:
            raise RuntimeError(f"Login failed HTTP {r.status}")
        return str(json.loads(raw)["access_token"])
    finally:
        conn.close()


def req(scheme: str, host: str, port: int, method: str, path: str, token: str,
        payload: Optional[Any] = None, timeout: float = 30.0, fresh: bool = False) -> Dict[str, Any]:
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    hdrs = {"Accept": "application/json", "Authorization": f"Bearer {token}",
            "Connection": "close" if fresh else "keep-alive"}
    if body is not None:
        hdrs["Content-Type"] = "application/json"
    t0 = time.perf_counter()
    c: Optional[http.client.HTTPConnection] = None
    try:
        c = make_conn(scheme, host, port, timeout) if fresh else get_conn(scheme, host, port, timeout)
        c.request(method, path, body=body, headers=hdrs)
        r = c.getresponse()
        raw = r.read()
        ms = (time.perf_counter() - t0) * 1000.0
        if fresh:
            c.close()
        try:
            data = json.loads(raw.decode("utf-8", errors="replace")) if raw else {}
        except Exception:
            data = {"raw": raw.decode("utf-8", errors="replace")[:200]}
        return {"status": r.status, "ms": ms, "bytes": len(raw), "data": data}
    except Exception as exc:
        ms = (time.perf_counter() - t0) * 1000.0
        if fresh and c is not None:
            try:
                c.close()
            except Exception:
                pass
        else:
            reset_conn()
        return {"status": 0, "ms": ms, "bytes": 0, "data": None, "error": type(exc).__name__}


def pct(vals: List[float], p: float) -> Optional[float]:
    if not vals:
        return None
    s = sorted(vals)
    k = (len(s) - 1) * (p / 100.0)
    f, c = math.floor(k), math.ceil(k)
    return round(s[int(k)] if f == c else s[f] + (s[c] - s[f]) * (k - f), 2)


def time_series(fn, warm_n: int = 5) -> Dict[str, Any]:
    first = fn()
    cold = round(first["ms"], 2)
    warm = []
    last = first
    errs = 0 if first["status"] == 200 else 1
    for _ in range(warm_n):
        r = fn()
        last = r
        warm.append(r["ms"])
        if r["status"] != 200:
            errs += 1
    return {
        "status": last["status"],
        "coldMs": cold,
        "warmN": len(warm),
        "warmP50Ms": pct(warm, 50),
        "warmP95Ms": pct(warm, 95),
        "errors": errs,
        "bytes": last["bytes"],
        "totalElements": ((last.get("data") or {}).get("page") or {}).get("totalElements") if isinstance(last.get("data"), dict) else None,
    }


def ingest_launch(scheme: str, host: str, port: int, q_proj: str, token: str, items_n: int = 25,
                  include_auto_ti_skipped: bool = False) -> Tuple[float, int]:
    lu = str(uuid.uuid4())
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    t0 = time.perf_counter()
    req(scheme, host, port, "POST", f"/api/v1/{q_proj}/launch", token, {
        "name": "fte-poc-probe-temp-launch",
        "uuid": lu,
        "startTime": now_iso,
        "mode": "DEFAULT",
        "attributes": [{"key": "pf.poc_temp_probe", "value": "deep_probe"}],
    }, fresh=True)
    su = str(uuid.uuid4())
    req(scheme, host, port, "POST", f"/api/v1/{q_proj}/item", token, {
        "name": "Probe Suite", "uuid": su, "startTime": now_iso, "type": "SUITE", "launchUuid": lu, "hasStats": True,
    })
    for i in range(items_n):
        iu = str(uuid.uuid4())
        nm = "Probe item 100% wildcard_check alpha" if (include_auto_ti_skipped and i == 0) else f"Probe ingest item {i}"
        req(scheme, host, port, "POST", f"/api/v1/{q_proj}/item/{su}", token, {
            "name": nm, "uuid": iu, "startTime": now_iso, "type": "STEP", "launchUuid": lu, "hasStats": True,
            "testCaseId": f"TC-PRB-{i:03d}",
        })
        fin: Dict[str, Any] = {"endTime": now_iso, "launchUuid": lu}
        if include_auto_ti_skipped and i == 1:
            # SKIPPED WITHOUT issueType=NOT_ISSUE -> RP assigns auto-TI (ti001)!
            fin["status"] = "SKIPPED"
        elif include_auto_ti_skipped and i == 2:
            fin["status"] = "FAILED"
            fin["issue"] = {"issueType": "ti001", "comment": "Failed TI probe"}
        else:
            fin["status"] = "PASSED"
        req(scheme, host, port, "PUT", f"/api/v1/{q_proj}/item/{iu}", token, fin)
    req(scheme, host, port, "PUT", f"/api/v1/{q_proj}/item/{su}", token, {
        "endTime": now_iso, "status": "FAILED" if include_auto_ti_skipped else "PASSED", "launchUuid": lu,
    })
    req(scheme, host, port, "PUT", f"/api/v1/{q_proj}/launch/{lu}/finish", token, {
        "endTime": now_iso, "status": "FAILED" if include_auto_ti_skipped else "PASSED",
    })
    elapsed_s = time.perf_counter() - t0
    lid = 0
    for _ in range(25):
        g = req(scheme, host, port, "GET", f"/api/v1/{q_proj}/launch/uuid/{lu}", token)
        if g["status"] == 200 and isinstance(g["data"], dict) and g["data"].get("id"):
            lid = int(g["data"]["id"])
            break
        time.sleep(0.1)
    return elapsed_s, lid


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--origin", default="http://rp-2607.localhost:18080")
    ap.add_argument("--project", default=ALLOWED_PROJECT)
    ap.add_argument("--tier-label", default="M")
    ap.add_argument("--warm-iters", type=int, default=5)
    ap.add_argument("--out", default="")
    args = ap.parse_args()

    if args.project in PROTECTED_PROJECTS or args.project != ALLOWED_PROJECT:
        print("REFUSED: protected project", file=sys.stderr)
        return 2

    scheme, host, port = parse_origin(args.origin)
    token = resolve_token(scheme, host, port)
    q_proj = urllib.parse.quote(args.project)
    eng_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    out_path = args.out or os.path.join(eng_dir, "evidence", "deep-probes-results.json")

    # Fetch all DEFAULT launches ordered by startTime DESC, number DESC (matching anchor filter order!)
    all_lids: List[int] = []
    pg = 1
    while True:
        r = req(scheme, host, port, "GET",
                f"/api/v1/{q_proj}/launch?page.page={pg}&page.size=300&page.sort=startTime,DESC&page.sort=number,DESC",
                token)
        assert r["status"] == 200
        rows = r["data"].get("content") or []
        for x in rows:
            if x.get("status") != "IN_PROGRESS":
                all_lids.append(int(x["id"]))
        if pg >= int(r["data"]["page"]["totalPages"]) or not rows:
            break
        pg += 1

    print(f"[deep_probes] tier={args.tier_label} total_default_launches={len(all_lids)}")
    broad_fid = -1
    temp_lids: List[int] = []
    results: Dict[str, Any] = {
        "tierLabel": args.tier_label,
        "executedAt": datetime.now(timezone.utc).isoformat(),
        "totalDefaultLaunches": len(all_lids),
    }

    try:
        # Create temporary anchor filter `number gte 1`
        cf = req(scheme, host, port, "POST", f"/api/v1/{q_proj}/filter", token, {
            "name": f"poc-fte-probe-anchor-{int(time.time())}",
            "type": "Launch",
            "conditions": [{"filteringField": "number", "condition": "gte", "value": "1"}],
            "orders": [{"sortingColumn": "startTime", "isAsc": False}, {"sortingColumn": "number", "isAsc": False}],
        })
        assert cf["status"] == 201, f"create filter failed: {cf}"
        broad_fid = int(cf["data"]["id"])
        base = "filter.eq.hasStats=true&filter.eq.hasChildren=false"
        det = "page.sort=startTime,DESC&page.sort=id,DESC"
        n_total = len(all_lids)
        newest_lid = all_lids[0]
        oldest_lid = all_lids[-1]

        # ===== P1: launchesLimit horizon & older launch masking =====
        p1: Dict[str, Any] = {
            "newestLaunchId": newest_lid,
            "oldestLaunchId": oldest_lid,
            "oldestRank": n_total,
        }
        r_below = req(scheme, host, port, "GET",
                      f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={max(1, n_total - 5)}&isLatest=false&filter.in.launchId={oldest_lid}&{base}&page.size=5",
                      token)
        r_exact = req(scheme, host, port, "GET",
                      f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&filter.in.launchId={oldest_lid}&{base}&page.size=5",
                      token)
        p1["oldestWithLimitBelowRank"] = {
            "launchesLimit": max(1, n_total - 5),
            "status": r_below["status"],
            "totalElements": ((r_below["data"] or {}).get("page") or {}).get("totalElements"),
        }
        p1["oldestWithLimitCoveringRank"] = {
            "launchesLimit": n_total,
            "status": r_exact["status"],
            "totalElements": ((r_exact["data"] or {}).get("page") or {}).get("totalElements"),
        }
        # Test high launchesLimit values (500, 1000, 5000, 100000) to confirm no server-side cap & check latency!
        p1["highLaunchesLimitLatency"] = {}
        for lim in (126, 500, 1000, 5000, 100000):
            p1["highLaunchesLimitLatency"][str(lim)] = time_series(
                lambda L=lim: req(scheme, host, port, "GET",
                                  f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={L}&isLatest=false&filter.in.launchId={','.join(str(x) for x in all_lids[:18])}&{base}&filter.cnt.name=margin&page.size=50&{det}",
                                  token),
                warm_n=args.warm_iters,
            )
        results["P1_launchesLimitHorizon"] = p1
        print("  P1 oldest below/at rank:", p1["oldestWithLimitBelowRank"]["totalElements"], "/", p1["oldestWithLimitCoveringRank"]["totalElements"])

        # ===== P2: filter.in.launchId cardinality & URL length ceiling =====
        p2: Dict[str, Any] = {}
        sizes = [s for s in (18, 50, 100, 126, 200, 300, 540) if s <= n_total]
        if n_total not in sizes:
            sizes.append(n_total)
        for sz in sizes:
            id_csv = ",".join(str(x) for x in all_lids[:sz])
            path = f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={max(n_total, 1000)}&isLatest=false&filter.in.launchId={id_csv}&{base}&filter.cnt.name=margin&page.size=50&{det}"
            m = time_series(lambda P=path: req(scheme, host, port, "GET", P, token), warm_n=args.warm_iters)
            m["urlLengthBytes"] = len(path)
            p2[f"ids_{sz}"] = m
            print(f"  P2 ids={sz} url={len(path)}B -> HTTP {m['status']} cold={m['coldMs']}ms p50={m['warmP50Ms']}ms p95={m['warmP95Ms']}ms total={m['totalElements']}")

        # Synthetic URL-length probe (repeat IDs to test Tomcat maxHttpHeaderSize ~8KB boundary safely!)
        p2["urlLengthBoundaryProbe"] = {}
        for synth_n in (500, 1000, 1400, 1600):
            synth_csv = ",".join(str(all_lids[i % n_total]) for i in range(synth_n))
            path = f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&filter.in.launchId={synth_csv}&{base}&page.size=1"
            rr = req(scheme, host, port, "GET", path, token, fresh=True)
            p2["urlLengthBoundaryProbe"][f"synth_{synth_n}"] = {"urlLengthBytes": len(path), "status": rr["status"], "ms": round(rr["ms"], 2)}
            print(f"  P2 boundary synth={synth_n} url={len(path)}B -> HTTP {rr['status']}")
        results["P2_inLaunchIdScaling"] = p2

        # ===== P3: Path D (c=1 and c=2 bounded fan-out) vs Strategy A+ for K = 1, 5, 18 =====
        p3: Dict[str, Any] = {}
        for k in (1, 5, 18):
            subset = all_lids[:k]
            # Strategy A+ (2 calls: assume launchId lookup simulated via GET /launch?page.size=k + GET /item)
            def run_ap(sub=subset, kk=k):
                t0 = time.perf_counter()
                r1 = req(scheme, host, port, "GET", f"/api/v1/{q_proj}/launch?page.page=1&page.size={kk}&page.sort=startTime,DESC", token)
                csv = ",".join(str(x) for x in sub)
                r2 = req(scheme, host, port, "GET", f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={max(n_total, 1000)}&isLatest=false&filter.in.launchId={csv}&{base}&filter.cnt.name=margin&page.size=50&{det}", token)
                return {"status": 200 if (r1["status"] == 200 and r2["status"] == 200) else 500,
                        "ms": (time.perf_counter() - t0) * 1000.0, "bytes": r1["bytes"] + r2["bytes"], "data": r2["data"]}

            def run_d(sub=subset, workers=2):
                t0 = time.perf_counter()
                tot_b = 0
                tot_hits = 0
                ok = True
                if workers == 1:
                    for lid in sub:
                        r = req(scheme, host, port, "GET", f"/api/v1/{q_proj}/item?filter.eq.launchId={lid}&{base}&filter.cnt.name=margin&page.size=50", token)
                        tot_b += r["bytes"]
                        if r["status"] != 200:
                            ok = False
                        else:
                            tot_hits += int(((r["data"] or {}).get("page") or {}).get("totalElements") or 0)
                else:
                    with ThreadPoolExecutor(max_workers=workers) as ex:
                        futs = [ex.submit(req, scheme, host, port, "GET",
                                          f"/api/v1/{q_proj}/item?filter.eq.launchId={lid}&{base}&filter.cnt.name=margin&page.size=50",
                                          token, None, 30.0, True) for lid in sub]
                        for f in as_completed(futs):
                            r = f.result()
                            tot_b += r["bytes"]
                            if r["status"] != 200:
                                ok = False
                            else:
                                tot_hits += int(((r["data"] or {}).get("page") or {}).get("totalElements") or 0)
                return {"status": 200 if ok else 500, "ms": (time.perf_counter() - t0) * 1000.0,
                        "bytes": tot_b, "data": {"page": {"totalElements": tot_hits}}}

            p3[f"k{k}"] = {
                "strategyAPlus_2req": time_series(run_ap, warm_n=args.warm_iters),
                "pathD_c1_seq": time_series(lambda s=subset: run_d(s, 1), warm_n=min(3, args.warm_iters)),
                "pathD_c2_par": time_series(lambda s=subset: run_d(s, 2), warm_n=min(3, args.warm_iters)),
            }
            print(f"  P3 k={k}: A+ p95={p3[f'k{k}']['strategyAPlus_2req']['warmP95Ms']}ms | D(c=1)={p3[f'k{k}']['pathD_c1_seq']['warmP95Ms']}ms | D(c=2)={p3[f'k{k}']['pathD_c2_par']['warmP95Ms']}ms")
        results["P3_pathD_vs_strategyAPlus"] = p3

        # ===== P4: statistics$executions$total=1 overhead, issueType=ti001 auto-TI on SKIPPED, LIKE escaping, LFLT-02 repeated `any` =====
        _, prb_lid = ingest_launch(scheme, host, port, q_proj, token, items_n=4, include_auto_ti_skipped=True)
        if prb_lid:
            temp_lids.append(prb_lid)
        time.sleep(0.3)

        r_ti_all = req(scheme, host, port, "GET",
                       f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total + 10}&isLatest=false&filter.eq.launchId={prb_lid}&{base}&filter.in.issueType=ti001&page.size=20",
                       token)
        r_ti_fail = req(scheme, host, port, "GET",
                        f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total + 10}&isLatest=false&filter.eq.launchId={prb_lid}&{base}&filter.in.issueType=ti001&filter.in.status=FAILED&page.size=20",
                        token)
        ti_statuses = sorted(str(x.get("status")) for x in ((r_ti_all["data"] or {}).get("content") or []))
        ti_fail_statuses = sorted(str(x.get("status")) for x in ((r_ti_fail["data"] or {}).get("content") or []))

        # SQL LIKE wildcard escaping (`%` and `_` inside `filter.cnt.name`)
        r_pct = req(scheme, host, port, "GET",
                    f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total + 10}&isLatest=false&filter.eq.launchId={prb_lid}&{base}&filter.cnt.name={urllib.parse.quote('100%')}&page.size=20",
                    token)
        r_pct_only = req(scheme, host, port, "GET",
                         f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total + 10}&isLatest=false&filter.eq.launchId={prb_lid}&{base}&filter.cnt.name={urllib.parse.quote('%')}&page.size=20",
                         token)
        r_under = req(scheme, host, port, "GET",
                      f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total + 10}&isLatest=false&filter.eq.launchId={prb_lid}&{base}&filter.cnt.name={urllib.parse.quote('wildcard_check')}&page.size=20",
                      token)
        r_under_only = req(scheme, host, port, "GET",
                           f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total + 10}&isLatest=false&filter.eq.launchId={prb_lid}&{base}&filter.cnt.name={urllib.parse.quote('_')}&page.size=20",
                           token)

        # Delete P4 temp launch before statTotal latency tests
        if prb_lid:
            req(scheme, host, port, "DELETE", f"/api/v1/{q_proj}/launch/{prb_lid}", token)
            temp_lids.remove(prb_lid)

        # LFLT-02: OR within same Launch attribute key (`filter.any.compositeAttribute`) & repeated `any` across 2 keys
        r_any_single = req(scheme, host, port, "GET",
                           f"/api/v1/{q_proj}/launch?filter.any.compositeAttribute=pf.env:sit,pf.env:uat&page.size=1", token)
        r_any_two = req(scheme, host, port, "GET",
                        f"/api/v1/{q_proj}/launch?filter.any.compositeAttribute=pf.env:sit,pf.env:uat&filter.any.compositeAttribute=pf.run_type:smoke,pf.run_type:adhoc&page.size=1", token)
        r_any_plus_has = req(scheme, host, port, "GET",
                             f"/api/v1/{q_proj}/launch?filter.any.compositeAttribute=pf.env:sit,pf.env:uat&filter.has.compositeAttribute=pf.run_type:regression&page.size=1", token)

        # IFLT-01: item query compositeAttribute inheriting launch-level attribute (`pf.instrument_type:EQ_CASH` is ONLY on launch, NOT item!)
        r_inherit = req(scheme, host, port, "GET",
                        f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&{base}&filter.has.compositeAttribute=pf.instrument_type:EQ_CASH&page.size=5",
                        token)

        # statistics$executions$total=1 overhead on full tier (unfiltered & with cnt.name)
        m_no_st = time_series(
            lambda: req(scheme, host, port, "GET", f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&{base}&page.size=50&{det}", token),
            warm_n=args.warm_iters,
        )
        m_with_st = time_series(
            lambda: req(scheme, host, port, "GET", f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&{base}&filter.eq.statistics$executions$total=1&page.size=50&{det}", token),
            warm_n=args.warm_iters,
        )
        m_cnt_no_st = time_series(
            lambda: req(scheme, host, port, "GET", f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&{base}&filter.cnt.name=variation+margin&page.size=50&{det}", token),
            warm_n=args.warm_iters,
        )
        m_cnt_with_st = time_series(
            lambda: req(scheme, host, port, "GET", f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&{base}&filter.eq.statistics$executions$total=1&filter.cnt.name=variation+margin&page.size=50&{det}", token),
            warm_n=args.warm_iters,
        )
        m_issue_ti = time_series(
            lambda: req(scheme, host, port, "GET", f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&{base}&filter.in.issueType=pb001,ti001&filter.in.status=FAILED&page.size=50&{det}", token),
            warm_n=args.warm_iters,
        )
        results["P4_filtersAndEscaping"] = {
            "statTotalEq1_unfiltered_without": m_no_st,
            "statTotalEq1_unfiltered_with": m_with_st,
            "statTotalEq1_cntName_without": m_cnt_no_st,
            "statTotalEq1_cntName_with": m_cnt_with_st,
            "issueType_pb001_ti001_FAILED": m_issue_ti,
            "autoTiSkippedCheck": {
                "probeItems": "1 PASSED, 1 SKIPPED(no issueType -> auto-TI), 1 FAILED(ti001), 1 PASSED",
                "filter_in_issueType_ti001_statuses": ti_statuses,
                "filter_in_issueType_ti001_AND_status_FAILED_statuses": ti_fail_statuses,
                "includesSkippedAutoTiWithoutStatusFilter": "SKIPPED" in ti_statuses,
            },
            "likeWildcardEscaping": {
                "cnt_100pct_matches": ((r_pct["data"] or {}).get("page") or {}).get("totalElements"),
                "cnt_literal_pct_matches_out_of_4": ((r_pct_only["data"] or {}).get("page") or {}).get("totalElements"),
                "cnt_wildcard_check_matches": ((r_under["data"] or {}).get("page") or {}).get("totalElements"),
                "cnt_literal_underscore_matches_out_of_4": ((r_under_only["data"] or {}).get("page") or {}).get("totalElements"),
                "percentProperlyEscaped": ((r_pct_only["data"] or {}).get("page") or {}).get("totalElements") == 1,
                "underscoreProperlyEscaped": ((r_under_only["data"] or {}).get("page") or {}).get("totalElements") == 1,
            },
            "LFLT02_anyCompositeAttribute": {
                "single_any_sit_or_uat": {"status": r_any_single["status"], "totalElements": ((r_any_single["data"] or {}).get("page") or {}).get("totalElements")},
                "repeated_any_two_keys": {"status": r_any_two["status"], "totalElements": ((r_any_two["data"] or {}).get("page") or {}).get("totalElements")},
                "any_plus_has_combined": {"status": r_any_plus_has["status"], "totalElements": ((r_any_plus_has["data"] or {}).get("page") or {}).get("totalElements")},
            },
            "IFLT01_itemCompositeInheritsLaunchOnlyAttr": {
                "query": "filter.has.compositeAttribute=pf.instrument_type:EQ_CASH (present ONLY on launch, NOT on item)",
                "status": r_inherit["status"],
                "totalElements": ((r_inherit["data"] or {}).get("page") or {}).get("totalElements"),
                "leaksInheritedLaunchAttr": int(((r_inherit["data"] or {}).get("page") or {}).get("totalElements") or 0) > 0,
            },
        }
        print(f"  P4 statTotal=1 p95: {m_no_st['warmP95Ms']} -> {m_with_st['warmP95Ms']}ms | cnt: {m_cnt_no_st['warmP95Ms']} -> {m_cnt_with_st['warmP95Ms']}ms | ti001_statuses={ti_statuses}")
        print(f"  P4 LIKE escape %={results['P4_filtersAndEscaping']['likeWildcardEscaping']['cnt_literal_pct_matches_out_of_4']}/4 _={results['P4_filtersAndEscaping']['likeWildcardEscaping']['cnt_literal_underscore_matches_out_of_4']}/4 | repeated_any={results['P4_filtersAndEscaping']['LFLT02_anyCompositeAttribute']['repeated_any_two_keys']}")

        # ===== P5: BENCH-17 Ingestion Contention — Baseline vs Paced c=1 (1 rps) vs Paced c=2 (2 rps) vs Unthrottled c=5 =====
        c_path = f"/api/v1/{q_proj}/item?filterId={broad_fid}&launchesLimit={n_total}&isLatest=false&{base}&filter.cnt.name=margin&page.page=1&page.size=50&{det}"
        # Warm-up ingest (discarded) + 2 baseline ingests (80 items each for clean overlap with paced searches!)
        items_p5 = 80
        _, w_lid = ingest_launch(scheme, host, port, q_proj, token, items_n=20)
        if w_lid:
            req(scheme, host, port, "DELETE", f"/api/v1/{q_proj}/launch/{w_lid}", token)
        base_runs: List[float] = []
        for _ in range(2):
            bs, blid = ingest_launch(scheme, host, port, q_proj, token, items_n=items_p5)
            if blid:
                temp_lids.append(blid)
            base_runs.append(bs)
        base_med = sum(base_runs) / len(base_runs)

        def run_ingest_under_load(workers: int, interval_s: float) -> Dict[str, Any]:
            stop_ev = threading.Event()
            lats: List[float] = []
            errs = 0
            lk = threading.Lock()
            def loop():
                nonlocal errs
                while not stop_ev.is_set():
                    t_req = time.perf_counter()
                    rr = req(scheme, host, port, "GET", c_path, token, fresh=True)
                    with lk:
                        lats.append(rr["ms"])
                        if rr["status"] != 200:
                            errs += 1
                    if interval_s > 0:
                        rem = interval_s - (time.perf_counter() - t_req)
                        if rem > 0:
                            stop_ev.wait(rem)
            ths = [threading.Thread(target=loop, daemon=True) for _ in range(workers)]
            for th in ths:
                th.start()
            try:
                dur_s, lid = ingest_launch(scheme, host, port, q_proj, token, items_n=items_p5)
                if lid:
                    temp_lids.append(lid)
            finally:
                stop_ev.set()
                for th in ths:
                    th.join(timeout=15)
            delta_pct = round(((dur_s - base_med) / max(base_med, 0.001)) * 100.0, 2)
            thr_drop_pct = round((1.0 - (base_med / max(dur_s, 0.001))) * 100.0, 2)
            return {
                "workers": workers,
                "pacingIntervalSec": interval_s,
                "ingestSeconds": round(dur_s, 3),
                "ingestItemsPerSec": round(float(items_p5) / max(dur_s, 0.001), 2),
                "durationDeltaPct": delta_pct,
                "throughputDropPct": thr_drop_pct,
                "searchesCompleted": len(lats),
                "achievedSearchRps": round(len(lats) / max(dur_s, 0.001), 2),
                "searchP50Ms": pct(lats, 50),
                "searchP95Ms": pct(lats, 95),
                "searchErrors": errs,
            }

        p5 = {
            "itemsPerIngestLaunch": items_p5,
            "baselineRunsSec": [round(x, 3) for x in base_runs],
            "baselineRefSec": round(base_med, 3),
            "baselineItemsPerSec": round(float(items_p5) / max(base_med, 0.001), 2),
            "paced_c1_1rps": run_ingest_under_load(1, 1.0),
            "paced_c2_1rps_each": run_ingest_under_load(2, 1.0),
            "unthrottled_c5_stress": run_ingest_under_load(5, 0.0),
        }
        results["P5_ingestionContentionProfiles"] = p5
        print(
            f"  P5 ingest base={p5['baselineRefSec']}s | "
            f"paced c1={p5['paced_c1_1rps']['ingestSeconds']}s (drop {p5['paced_c1_1rps']['throughputDropPct']}%) | "
            f"paced c2={p5['paced_c2_1rps_each']['ingestSeconds']}s (drop {p5['paced_c2_1rps_each']['throughputDropPct']}%) | "
            f"stress c5={p5['unthrottled_c5_stress']['ingestSeconds']}s (drop {p5['unthrottled_c5_stress']['throughputDropPct']}%)"
        )
    finally:
        if broad_fid > 0:
            req(scheme, host, port, "DELETE", f"/api/v1/{q_proj}/filter/{broad_fid}", token)
        for tlid in temp_lids:
            req(scheme, host, port, "DELETE", f"/api/v1/{q_proj}/launch/{tlid}", token)

    # Confirm 0 leftover poc-fte-* filters
    rem = req(scheme, host, port, "GET", f"/api/v1/{q_proj}/filter?page.size=50", token)
    results["leftoverPocFilters"] = [x["name"] for x in ((rem["data"] or {}).get("content") or []) if str(x.get("name", "")).startswith("poc-fte-")]

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    doc: Dict[str, Any] = {"project": args.project, "tiers": {}}
    if os.path.exists(out_path):
        try:
            loaded = json.load(open(out_path, "r", encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("tiers"), dict):
                doc = loaded
        except Exception:
            pass
    doc["tiers"][args.tier_label] = results
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2)
    print(f"[deep_probes] Saved {out_path} | leftover filters={len(results['leftoverPocFilters'])}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
