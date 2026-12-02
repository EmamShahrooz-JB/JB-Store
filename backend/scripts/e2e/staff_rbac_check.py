"""Dev-only end-to-end RBAC check against a running stack (real HTTP, real cookies/CSRF).

  stage 1:  python -m scripts.e2e.staff_rbac_check request PHONE
  stage 2:  python -m scripts.e2e.staff_rbac_check verify PHONE OTP_CODE

Never point this at production. State lives in backend/var/ (gitignored).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import httpx
import pyotp

BASE = "http://localhost:3000"  # through the Next.js proxy, like a browser
VAR = Path(__file__).resolve().parents[2] / "var"


def _client(phone: str) -> httpx.Client:
    c = httpx.Client(base_url=BASE, timeout=20)
    f = VAR / f"e2e_cookies_{phone}.json"
    if f.exists():
        for k, v in json.loads(f.read_text()).items():
            c.cookies.set(k, v)
    return c


def _save(c: httpx.Client, phone: str) -> None:
    VAR.mkdir(exist_ok=True)
    (VAR / f"e2e_cookies_{phone}.json").write_text(json.dumps({k: v for k, v in c.cookies.items()}))


def _h(c: httpx.Client) -> dict:
    return {"X-CSRF-Token": c.cookies.get("jb_csrf") or ""}


def main() -> int:
    stage, phone = sys.argv[1], sys.argv[2]
    c = _client(phone)
    if stage == "request":
        r = c.post("/api/v1/auth/otp/request", json={"phone": phone}, headers=_h(c))
        print("otp/request", r.status_code, r.json().get("ok"))
        _save(c, phone)
        return 0

    r = c.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": sys.argv[3]}, headers=_h(c))
    print("otp/verify", r.status_code, r.json().get("ok"))
    r = c.get("/api/v1/admin/me")
    print("admin/me before MFA ->", r.status_code, r.json().get("error", {}).get("code"))

    secret_file = VAR / "dev_totp_secrets.txt"
    known = dict(line.split()[:2] for line in secret_file.read_text().splitlines() if line.strip()) if secret_file.exists() else {}
    if phone in known:
        r = c.post("/api/v1/auth/mfa/verify", json={"code": pyotp.TOTP(known[phone]).now()}, headers=_h(c))
        print("mfa/verify", r.status_code, r.json().get("ok"))
    else:
        s = c.post("/api/v1/auth/mfa/setup", headers=_h(c)).json()["data"]["secret"]
        r = c.post("/api/v1/auth/mfa/enable", json={"code": pyotp.TOTP(s).now()}, headers=_h(c))
        print("mfa/enable", r.status_code, r.json().get("ok"))
        with secret_file.open("a") as fh:
            fh.write(f"{phone} {s}\n")
    _save(c, phone)

    me = c.get("/api/v1/admin/me").json()["data"]
    print("roles:", [x if isinstance(x, str) else x.get("code") for x in me.get("roles", [])])
    print("perms:", sorted(me.get("permissions", [])))
    checks = [
        ("GET", "/api/v1/admin/orders", None), ("GET", "/api/v1/admin/orders/JB-2612482923", None),
        ("GET", "/api/v1/admin/tickets", None), ("GET", "/api/v1/admin/users", None), ("GET", "/api/v1/admin/users/1", None),
        ("GET", "/api/v1/admin/orders-export?format=csv", None), ("GET", "/api/v1/admin/users-export?format=xlsx", None),
        ("GET", "/api/v1/admin/finance/reports/payments", None), ("GET", "/api/v1/admin/finance/ledger-summary", None),
        ("GET", "/api/v1/admin/settings", None), ("GET", "/api/v1/admin/audit-logs", None), ("GET", "/api/v1/admin/coupons", None),
        ("POST", "/api/v1/admin/users/1/wallet-adjust", {"direction": "credit", "amount": "1000", "reason": "rbac-probe", "request_id": "rbac-probe-support-1"}),
        ("PUT", "/api/v1/admin/settings/pricing", {"value": {"default_profit_percent": "99"}}),
        ("POST", "/api/v1/admin/orders/JB-2612482923/refund", {"reason": "rbac-probe"}),
        ("PUT", "/api/v1/admin/users/1/roles", {"roles": ["owner"]}),
    ]
    # Mutating probes must only ever be *denied*; skip them when the role legitimately holds the permission.
    guard = {"/wallet-adjust": "finance.manage", "/settings/pricing": "settings.manage", "/refund": "finance.manage", "/roles": "roles.manage"}
    perms = set(me.get("permissions", []))
    for m, path, body in checks:
        need = next((pp for frag, pp in guard.items() if m != "GET" and frag in path), None)
        if need and (need in perms or "*" in perms):
            print(f"{m:5} {path:55} skipped (role holds {need})")
            continue
        r = c.request(m, path, json=body, headers=_h(c))
        code = r.json().get("error", {}).get("code") if r.headers.get("content-type", "").startswith("application/json") else r.headers.get("content-type")
        print(f"{m:5} {path:55} {r.status_code} {code or ''}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
