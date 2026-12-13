#!/usr/bin/env python3
"""
Cleanup utility for the isolated Find Test Executions POC project (`qi-fte-poc`).

Safety invariants:
- Dry-run by default; pass `--execute` to perform any mutation.
- Hard allowlist blocks active/shared/validation projects (`clearing`, `risk`,
  `trading`, `nick_personal`, `qi-ui-stress-validation`) unconditionally.
- By default removes ONLY disposable Saved Filters whose name starts with `poc-fte-`.
- Deleting POC launches requires BOTH `--delete-launches` AND `--confirm-project <project>`
  and deletes ONLY launches carrying the `pf.poc_slot` attribute (never arbitrary launches).
- Reads `RP_API_KEY` OR (`RP_USER` + `RP_PASS`) strictly from environment variables; never
  embeds, logs, or writes credentials.
"""

from __future__ import annotations

import argparse
import base64
import http.client
import json
import os
import sys
import urllib.parse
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
ALLOWED_DEFAULT_PROJECT = "qi-fte-poc"
FILTER_PREFIX = "poc-fte-"


def parse_origin(origin: str) -> Tuple[str, str, int]:
    parsed = urllib.parse.urlparse(origin)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"Unsupported scheme: {parsed.scheme}")
    host = parsed.hostname or "rp-2607.localhost"
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    return parsed.scheme, host, port


def make_conn(scheme: str, host: str, port: int, timeout: float = 20.0) -> http.client.HTTPConnection:
    if scheme == "https":
        return http.client.HTTPSConnection(host, port, timeout=timeout)
    return http.client.HTTPConnection(host, port, timeout=timeout)


def resolve_token(scheme: str, host: str, port: int) -> str:
    api_key = os.environ.get("RP_API_KEY", "").strip()
    if api_key:
        return api_key
    user = os.environ.get("RP_USER", "").strip()
    pw = os.environ.get("RP_PASS", "")
    if not user or not pw:
        raise RuntimeError("Set RP_API_KEY or both RP_USER and RP_PASS in environment variables.")
    conn = make_conn(scheme, host, port)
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
        resp = conn.getresponse()
        raw = resp.read().decode("utf-8", errors="replace")
        if resp.status != 200:
            raise RuntimeError(f"OAuth token request failed with HTTP {resp.status}")
        return str(json.loads(raw)["access_token"])
    finally:
        conn.close()


def http_json(
    conn: http.client.HTTPConnection,
    method: str,
    path: str,
    token: str,
    payload: Optional[Any] = None,
) -> Tuple[int, Any]:
    headers = {"Accept": "application/json", "Authorization": f"Bearer {token}"}
    body: Optional[bytes] = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload).encode("utf-8")
    conn.request(method, path, body=body, headers=headers)
    resp = conn.getresponse()
    raw = resp.read().decode("utf-8", errors="replace")
    try:
        data = json.loads(raw) if raw else {}
    except Exception:
        data = {"raw": raw[:300]}
    return resp.status, data


def list_poc_filters(conn: http.client.HTTPConnection, project: str, token: str, prefix: str) -> List[Dict[str, Any]]:
    found: List[Dict[str, Any]] = []
    page = 1
    while True:
        st, data = http_json(conn, "GET", f"/api/v1/{urllib.parse.quote(project)}/filter?page.page={page}&page.size=100", token)
        if st != 200 or not isinstance(data, dict):
            raise RuntimeError(f"Failed listing filters: HTTP {st}")
        content = data.get("content") or []
        for f in content:
            name = str(f.get("name", ""))
            if name.startswith(prefix):
                found.append({"id": f["id"], "name": name, "owner": f.get("owner")})
        total_pages = int((data.get("page") or {}).get("totalPages") or 1)
        if page >= total_pages or not content:
            break
        page += 1
    return found


def list_poc_launches(conn: http.client.HTTPConnection, project: str, token: str) -> List[Dict[str, Any]]:
    found: List[Dict[str, Any]] = []
    for endpoint in ("launch", "launch/mode"):
        sep = "&" if "?" in endpoint else "?"
        page = 1
        while True:
            path = f"/api/v1/{urllib.parse.quote(project)}/{endpoint}{sep}page.page={page}&page.size=100"
            st, data = http_json(conn, "GET", path, token)
            if st != 200 or not isinstance(data, dict):
                break
            content = data.get("content") or []
            for l in content:
                attrs = l.get("attributes") or []
                slot = next((a.get("value") for a in attrs if a.get("key") == "pf.poc_slot"), None)
                if slot is not None:
                    found.append({"id": l["id"], "name": l.get("name"), "mode": l.get("mode"), "slot": slot})
            total_pages = int((data.get("page") or {}).get("totalPages") or 1)
            if page >= total_pages or not content:
                break
            page += 1
    return found


def main() -> int:
    ap = argparse.ArgumentParser(description="Clean up disposable FTE POC filters (and optionally POC launches).")
    ap.add_argument("--origin", default="http://rp-2607.localhost:18080", help="ReportPortal base origin")
    ap.add_argument("--project", default=ALLOWED_DEFAULT_PROJECT, help="Target disposable project (default: qi-fte-poc)")
    ap.add_argument("--filter-prefix", default=FILTER_PREFIX, help="Prefix of disposable Saved Filters to delete")
    ap.add_argument("--delete-launches", action="store_true", help="Also delete launches carrying pf.poc_slot attribute")
    ap.add_argument("--confirm-project", default="", help="Must match --project when --delete-launches is passed")
    ap.add_argument("--execute", action="store_true", help="Actually execute deletes (otherwise dry-run)")
    args = ap.parse_args()

    project = args.project.strip()
    if project.lower() in PROTECTED_PROJECTS or project != ALLOWED_DEFAULT_PROJECT:
        print(f"REFUSED: Project '{project}' is protected or outside disposable allowlist ({ALLOWED_DEFAULT_PROJECT}).", file=sys.stderr)
        return 2
    if not args.filter_prefix or not args.filter_prefix.startswith("poc-fte-"):
        print("REFUSED: --filter-prefix must start with 'poc-fte-'.", file=sys.stderr)
        return 2
    if args.delete_launches and args.confirm_project != project:
        print(f"REFUSED: --delete-launches requires --confirm-project {project}.", file=sys.stderr)
        return 2

    scheme, host, port = parse_origin(args.origin)
    token = resolve_token(scheme, host, port)
    conn = make_conn(scheme, host, port, timeout=30.0)
    try:
        filters = list_poc_filters(conn, project, token, args.filter_prefix)
        print(f"[cleanup] project={project} mode={'EXECUTE' if args.execute else 'DRY-RUN'}")
        print(f"[cleanup] disposable filters matching '{args.filter_prefix}*': {len(filters)}")
        for f in filters:
            if args.execute:
                st, _ = http_json(conn, "DELETE", f"/api/v1/{urllib.parse.quote(project)}/filter/{f['id']}", token)
                print(f"  DELETED filter id={f['id']} name={f['name']} -> HTTP {st}")
            else:
                print(f"  WOULD DELETE filter id={f['id']} name={f['name']}")

        if args.delete_launches:
            launches = list_poc_launches(conn, project, token)
            print(f"[cleanup] POC launches with pf.poc_slot: {len(launches)}")
            if args.execute and launches:
                ids = [l["id"] for l in launches]
                # Bulk delete in chunks of 50
                for i in range(0, len(ids), 50):
                    chunk = ids[i : i + 50]
                    qs = ",".join(str(x) for x in chunk)
                    st, resp = http_json(conn, "DELETE", f"/api/v1/{urllib.parse.quote(project)}/launch?ids={qs}", token)
                    print(f"  BULK DELETE launches [{i+1}..{i+len(chunk)}/{len(ids)}] -> HTTP {st} ({str(resp)[:120]})")
            else:
                for l in launches[:15]:
                    print(f"  WOULD DELETE launch id={l['id']} mode={l['mode']} slot={l['slot']} name={l['name']}")
                if len(launches) > 15:
                    print(f"  ... and {len(launches) - 15} more")
    finally:
        conn.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
