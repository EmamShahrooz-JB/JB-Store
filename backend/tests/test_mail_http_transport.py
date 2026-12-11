"""HTTP mail transport: a real loopback HTTP server stands in for JB-Store-Mail.

Not a live-send claim. These tests pin the contract the application depends on:
status codes map to EmailDeliveryError semantics, and a misconfigured transport
never looks "ready".
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest
from pydantic import SecretStr

from app.core.config import settings
from app.services import email_delivery as delivery

TOKEN = "0" * 64


class Shim(BaseHTTPRequestHandler):
    status = 200
    seen = []
    reply = {"provider_message_id": "<generated@auth.example.com>"}

    def log_message(self, *args):  # keep test output clean
        pass

    def _body(self):
        length = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(length) or b"{}")

    def do_GET(self):
        type(self).seen.append(("GET", self.path, self.headers.get("Authorization")))
        self._reply(200 if self.path == "/healthz" else 404, {"ok": True})

    def do_POST(self):
        type(self).seen.append(("POST", self.path, self.headers.get("Authorization"), self._body()))
        self._reply(self.status, self.reply)

    def _reply(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        if status == 429:
            self.send_header("Retry-After", "42")
        self.end_headers()
        self.wfile.write(body)


@pytest.fixture
def shim(monkeypatch):
    Shim.status, Shim.seen = 200, []
    server = ThreadingHTTPServer(("127.0.0.1", 0), Shim)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d" % server.server_address[1]
    for key, value in dict(MAIL_TRANSPORT="http", MAIL_SENDER_DOMAIN="auth.example.com",
                           MAIL_HTTP_URL=base + "/send",
                           MAIL_HTTP_TOKEN=SecretStr(TOKEN),
                           MAIL_HTTP_FROM="JB Store <no-reply@auth.example.com>",
                           SMTP_HOST="", SMTP_USER="", SMTP_FROM="",
                           SITE_URL="https://shop.example.com").items():
        monkeypatch.setattr(settings, key, value)
    yield Shim
    server.shutdown()
    server.server_close()


def test_success_returns_server_message_id(shim):
    message_id = delivery._send_http("buyer@example.org", "سلام", "متن", "<b>متن</b>", "verification:1")
    assert message_id == "<generated@auth.example.com>"
    method, path, auth, body = shim.seen[-1]
    assert (method, path, auth) == ("POST", "/send", "Bearer " + TOKEN)
    assert body == {"to": "buyer@example.org", "subject": "سلام", "text": "متن",
                    "html": "<b>متن</b>", "delivery_key": "verification:1"}


@pytest.mark.parametrize("status,code,retryable,retry_after", [
    (401, "mail_http_unauthorized", False, 120),
    (400, "mail_http_rejected", False, 120),
    (422, "mail_http_rejected", False, 120),
    (429, "mail_http_rate_limited", True, 42),
    (500, "mail_http_unavailable", True, 120),
    (502, "mail_http_unavailable", True, 120),
])
def test_status_codes_map_to_errors(shim, status, code, retryable, retry_after):
    shim.status = status
    with pytest.raises(delivery.EmailDeliveryError) as excinfo:
        delivery._send_http("buyer@example.org", "s", "t", None, "k")
    assert excinfo.value.code == code
    assert excinfo.value.retryable is retryable
    assert excinfo.value.uncertain is False
    assert excinfo.value.retry_after == retry_after


def test_unreachable_is_retryable(shim, monkeypatch):
    monkeypatch.setattr(settings, "MAIL_HTTP_URL", "http://127.0.0.1:1/send")
    with pytest.raises(delivery.EmailDeliveryError) as excinfo:
        delivery._send_http("buyer@example.org", "s", "t", None, "k")
    assert excinfo.value.code == "mail_http_unreachable" and excinfo.value.retryable
    assert excinfo.value.uncertain is False


def test_health_check_proves_token(shim, monkeypatch):
    import asyncio
    # The loopback stand-in speaks http://; https enforcement is covered separately below.
    monkeypatch.setattr(delivery, "configured", lambda: True)
    assert asyncio.run(delivery.check_connection()) == "http_ok"
    assert shim.seen[-1] == ("GET", "/healthz", "Bearer " + TOKEN)


def test_health_check_reports_non_200(shim, monkeypatch):
    import asyncio
    monkeypatch.setattr(delivery, "configured", lambda: True)
    monkeypatch.setattr(settings, "MAIL_HTTP_URL", settings.MAIL_HTTP_URL.replace("/send", "/nope"))
    with pytest.raises(delivery.EmailDeliveryError) as excinfo:
        asyncio.run(delivery.check_connection())
    assert excinfo.value.code == "mail_http_unavailable"


def test_http_transport_needs_no_smtp_credentials(shim):
    assert delivery.mail_transport() == "http"
    # http:// fails the https rule, everything else is fine.
    assert delivery.config_problems() == ["MAIL_HTTP_URL must be a canonical https URL"]
    settings.MAIL_HTTP_URL = "https://mail.example.com/send"
    assert delivery.config_problems() == []
    assert delivery.configured() is True


def test_http_config_rejects_weak_token_and_missing_from(shim, monkeypatch):
    monkeypatch.setattr(settings, "MAIL_HTTP_URL", "https://mail.example.com/send")
    monkeypatch.setattr(settings, "MAIL_HTTP_TOKEN", SecretStr("short"))
    monkeypatch.setattr(settings, "MAIL_HTTP_FROM", "")
    assert delivery.config_problems() == ["MAIL_HTTP_TOKEN must be at least 32 characters", "MAIL_HTTP_FROM"]
    assert delivery.configured() is False


def test_sender_domain_comes_from_http_from(shim):
    assert delivery.sender_address() == "auth.example.com"


def test_http_sender_cannot_be_gmail(shim, monkeypatch):
    monkeypatch.setattr(settings, "MAIL_HTTP_URL", "https://mail.example.com/send")
    monkeypatch.setattr(settings, "MAIL_HTTP_FROM", "JB Store <sender@gmail.com>")
    assert delivery.config_problems() == ["MAIL_HTTP_FROM domain must be auth.example.com"]


def test_deliver_routes_to_http(shim):
    assert delivery._deliver("buyer@example.org", "s", "t", None, "<m@x>", "k") == \
        "<generated@auth.example.com>"
    assert shim.seen[-1][0] == "POST"
