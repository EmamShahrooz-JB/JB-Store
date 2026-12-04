"""Security hardening: strict CORS, uniform error envelope, headers, docs off, cookies, CSP reports, security.txt."""
import uuid

from app.core.config import settings

GOOD = settings.cors_origins[0]  # the configured allow-list (CORS_ORIGINS, else SITE_URL)
EVIL = "https://evil-attacker.example"


async def test_cors_allowed_origin_gets_headers(client):
    r = await client.get("/api/v1/payments/gateways", headers={"Origin": GOOD})
    assert r.headers["access-control-allow-origin"] == GOOD
    assert r.headers["access-control-allow-credentials"] == "true"
    assert "origin" in r.headers["vary"].lower()


async def test_cors_foreign_and_null_origin_get_nothing(client):
    for origin in (EVIL, "null", GOOD + ".evil.example", GOOD + ":8443"):
        r = await client.get("/api/v1/payments/gateways", headers={"Origin": origin})
        assert r.status_code == 200
        assert not any(k.lower().startswith("access-control-") for k in r.headers), (origin, dict(r.headers))


async def test_cors_preflight(client):
    pre = {"Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "content-type,x-csrf-token"}
    r = await client.options("/api/v1/users/me", headers={"Origin": GOOD, **pre})
    assert r.status_code == 204
    assert r.headers["access-control-allow-origin"] == GOOD
    assert set(r.headers["access-control-allow-methods"].split(", ")) == {"GET", "POST", "PATCH", "PUT", "DELETE"}
    r = await client.options("/api/v1/users/me", headers={"Origin": EVIL, **pre})
    assert r.status_code == 403
    assert not any(k.lower().startswith("access-control-") for k in r.headers)
    # method / header outside the allow-list
    r = await client.options("/api/v1/users/me", headers={"Origin": GOOD, "Access-Control-Request-Method": "TRACE"})
    assert r.status_code == 403
    r = await client.options("/api/v1/users/me", headers={"Origin": GOOD, "Access-Control-Request-Method": "GET",
                                                           "Access-Control-Request-Headers": "x-evil"})
    assert r.status_code == 403


async def test_uniform_error_envelope(client):
    r = await client.get("/api/v1/definitely-not-here")
    assert r.status_code == 404
    assert r.json() == {"ok": False, "error": {"code": "not_found", "message": r.json()["error"]["message"], "details": None}}
    r = await client.delete("/api/v1/health")
    assert r.status_code == 405 and r.json()["error"]["code"] == "method_not_allowed" and r.json()["ok"] is False
    assert "allow" in r.headers
    r = await client.get("/uploads/nope/missing.png")
    assert r.status_code == 404 and r.json()["ok"] is False
    assert '"detail"' not in r.text


async def test_unhandled_exception_has_no_stacktrace(client):
    from app.main import app

    async def boom():
        raise RuntimeError("secret internal detail /srv/app.py line 42")

    app.add_api_route("/api/v1/__boom_test__", boom)
    try:
        r = await client.get("/api/v1/__boom_test__")
    finally:
        app.router.routes = [rt for rt in app.router.routes if getattr(rt, "path", "") != "/api/v1/__boom_test__"]
    assert r.status_code == 500
    assert r.json() == {"ok": False, "error": {"code": "server_error", "message": "خطای داخلی سرور", "details": None}}
    assert "secret" not in r.text and "Traceback" not in r.text


async def test_docs_disabled_by_default(client):
    assert (await client.get("/api/docs")).status_code == 404
    assert (await client.get("/api/openapi.json")).status_code == 404


async def test_api_security_headers(client):
    r = await client.get("/health")
    assert r.headers["x-frame-options"] == "DENY"
    assert r.headers["x-content-type-options"] == "nosniff"


async def test_session_cookie_flags_on_https(client, monkeypatch):
    from app.services import auth as auth_service
    monkeypatch.setattr(auth_service, "random_digits", lambda n=6: "123456")
    phone = "0912" + str(uuid.uuid4().int)[:7]
    await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    # COOKIE_SECURE=false in tests, but the edge says the visitor used HTTPS -> Secure must still be set
    r = await client.post("/api/v1/auth/otp/verify", json={"phone": phone, "code": "123456"}, headers={"X-Forwarded-Proto": "https"})
    assert r.status_code == 200
    cookies = r.headers.get_list("set-cookie")
    sess = next(c for c in cookies if c.startswith("jb_session="))
    csrf = next(c for c in cookies if c.startswith("jb_csrf="))
    low = sess.lower()
    assert "httponly" in low and "secure" in low and "samesite=lax" in low and "path=/" in low
    assert "httponly" not in csrf.lower() and "secure" in csrf.lower()  # double-submit token must be JS-readable
    # the test transport is plain http, so the jar won't replay Secure cookies — send them explicitly
    sess_val, csrf_val = r.cookies["jb_session"], r.cookies["jb_csrf"]
    client.cookies.clear()
    r = await client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf_val, "X-Forwarded-Proto": "https",
                                                          "Cookie": f"jb_session={sess_val}; jb_csrf={csrf_val}"})
    assert r.status_code == 200, r.text
    cleared = next(c for c in r.headers.get_list("set-cookie") if c.startswith("jb_session="))
    assert "max-age=0" in cleared.lower() and "secure" in cleared.lower() and "httponly" in cleared.lower()
    client.cookies.clear()


async def test_csp_report_endpoint(client):
    legacy = {"csp-report": {"document-uri": "http://shop.test/", "violated-directive": "script-src", "blocked-uri": "https://x.example/a.js"}}
    r = await client.post("/api/v1/csp-report", json=legacy, headers={"Content-Type": "application/csp-report"})
    assert r.status_code == 204
    modern = [{"type": "csp-violation", "body": {"documentURL": "http://shop.test/", "effectiveDirective": "img-src"}}]
    r = await client.post("/api/v1/csp-report", json=modern, headers={"Content-Type": "application/reports+json"})
    assert r.status_code == 204
    r = await client.post("/api/v1/csp-report", content=b"not json", headers={"Content-Type": "application/csp-report"})
    assert r.status_code == 204
    r = await client.post("/api/v1/csp-report", content=b"x" * 20000, headers={"Content-Type": "application/csp-report"})
    assert r.status_code == 204


async def test_security_txt(client):
    r = await client.get("/api/v1/security.txt")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/plain")
    body = r.text
    assert "Contact: " in body and "Expires: " in body and "Policy: http://shop.test/security-policy" in body
    assert "Canonical: http://shop.test/.well-known/security.txt" in body


async def test_client_ip_header(monkeypatch):
    from starlette.requests import Request

    from app.api.deps import client_ip
    from app.core.config import settings
    scope = {"type": "http", "headers": [(b"cf-connecting-ip", b"203.0.113.9"), (b"x-forwarded-for", b"1.1.1.1, 10.0.0.1")],
             "client": ("10.0.0.2", 1)}
    monkeypatch.setattr(settings, "CLIENT_IP_HEADER", "cf-connecting-ip")
    assert client_ip(Request(scope)) == "203.0.113.9"
    monkeypatch.setattr(settings, "CLIENT_IP_HEADER", "")
    assert client_ip(Request(scope)) != "203.0.113.9"
