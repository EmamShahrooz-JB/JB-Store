#!/usr/bin/env python3
"""HTTP -> SMTP shim for the independent JB-Store-Mail Runtime.

The mail host has no public TCP SMTP port, so the app cannot speak SMTP to it.
This shim is published through the Runtime's HTTPS ingress and hands each
accepted message to local Postfix, which DKIM-signs and delivers it.

Contract
--------
POST /send
  Authorization: Bearer <token>
  {"to": "<address>", "subject": "...", "text": "...", "html": "...",
   "delivery_key": "verification:42"}

  200 {"provider_message_id": "<Message-ID>"}
  401 bad/low token      400 bad payload      413 too large
  429 too many requests  502 Postfix refused the message

Design notes
------------
* stdlib only: the host is a 1 GB sandbox with no pip budget.
* the token is compared with hmac.compare_digest, never `==`.
* the From address is fixed here, not taken from the payload: an open relay for
  arbitrary senders would destroy the domain's reputation.
* the fixed sender must belong to the JB-Store mail domain; Gmail or another
  unrelated sender can never be enabled through an environment typo.
* a client supplied Date/Message-ID is never honoured; Postfix and this shim
  generate them so a replay cannot forge a timestamp.
"""
from __future__ import annotations

import hmac
import json
import os
import re
import subprocess
import sys
import time
from collections import deque
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock

LISTEN = os.environ.get("SHIM_LISTEN", "127.0.0.1")
PORT = int(os.environ.get("SHIM_PORT", "8025"))
FROM_NAME = os.environ.get("SHIM_FROM_NAME", "جی‌بی استور")
FROM_ADDR = os.environ.get("SHIM_FROM_ADDR", "no-reply@auth.shahroozjb.ir")
SENDER_DOMAIN = os.environ.get("SHIM_SENDER_DOMAIN", "auth.shahroozjb.ir").strip().lower().rstrip(".")
TOKEN_FILE = os.environ.get("SHIM_TOKEN_FILE", "/etc/jb-mail-http.token")
SENDMAIL = os.environ.get("SHIM_SENDMAIL", "/usr/sbin/sendmail")
MAX_BYTES = int(os.environ.get("SHIM_MAX_BYTES", str(256 * 1024)))
RATE_PER_MIN = int(os.environ.get("SHIM_RATE_PER_MIN", "120"))

ADDR_RE = re.compile(r"^[^@\s<>,;\"\\]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,}$")


def validate_sender() -> None:
    if not ADDR_RE.match(FROM_ADDR) or FROM_ADDR.count("@") != 1:
        sys.exit("SHIM_FROM_ADDR must be a valid email address")
    domain = FROM_ADDR.rsplit("@", 1)[1].lower().rstrip(".")
    if not SENDER_DOMAIN or domain != SENDER_DOMAIN:
        sys.exit("SHIM_FROM_ADDR must belong to SHIM_SENDER_DOMAIN")
    if any(char in FROM_ADDR for char in "\r\n"):
        sys.exit("SHIM_FROM_ADDR must not contain header newlines")


def load_token() -> str:
    try:
        with open(TOKEN_FILE, "r", encoding="utf-8") as fh:
            return fh.read().strip()
    except OSError:
        sys.exit(f"cannot read token file {TOKEN_FILE}")


validate_sender()
_token = load_token()
_hits: deque[float] = deque()
_hits_lock = Lock()


def _rate_ok() -> bool:
    now = time.time()
    with _hits_lock:
        while _hits and now - _hits[0] > 60:
            _hits.popleft()
        if len(_hits) >= RATE_PER_MIN:
            return False
        _hits.append(now)
        return True


def build_message(payload: dict) -> tuple[str, str]:
    to = str(payload.get("to", "")).strip()
    subject = str(payload.get("subject", "")).strip()
    text = payload.get("text")
    html = payload.get("html")

    if not ADDR_RE.match(to):
        raise ValueError("bad_recipient")
    if not subject or len(subject) > 900 or "\n" in subject or "\r" in subject:
        raise ValueError("bad_subject")
    if not text and not html:
        raise ValueError("empty_body")

    msg = EmailMessage()
    msg["From"] = f"{FROM_NAME} <{FROM_ADDR}>"
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=False)
    msg["Message-ID"] = make_msgid(domain=FROM_ADDR.split("@", 1)[1])
    msg["Auto-Submitted"] = "auto-generated"
    if payload.get("delivery_key"):
        # idempotency marker: shows up in Postfix logs and mail headers
        msg["X-JB-Delivery-Key"] = str(payload["delivery_key"])[:120]

    if html:
        msg.set_content(text or "این پیام را در نمایشگر HTML ببینید.")
        msg.add_alternative(str(html), subtype="html")
    else:
        msg.set_content(str(text))
    return to, msg.as_string()


class Handler(BaseHTTPRequestHandler):
    server_version = "jb-mail-shim"
    sys_version = ""

    LOG_PATH = os.environ.get("SHIM_LOG", "/var/log/mail-shim.log")

    def log_message(self, fmt: str, *args) -> None:  # keep stderr quiet, we log ourselves
        line = "%s %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), fmt % args)
        try:
            with open(self.LOG_PATH, "a", encoding="utf-8") as fh:
                fh.write(line + "\n")
        except OSError:
            # never let a log directory break a delivery
            print(line, file=sys.stderr, flush=True)

    def _send(self, code: int, body: dict) -> None:
        raw = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path == "/healthz":
            self._send(200, {"ok": True})
        else:
            self._send(404, {"error": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/send":
            return self._send(404, {"error": "not_found"})

        auth = self.headers.get("Authorization", "")
        given = auth[7:] if auth.startswith("Bearer ") else ""
        if not given or not hmac.compare_digest(given, _token):
            return self._send(401, {"error": "unauthorized"})
        if not _rate_ok():
            return self._send(429, {"error": "rate_limited"})

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._send(400, {"error": "bad_length"})
        if length <= 0 or length > MAX_BYTES:
            return self._send(413, {"error": "payload_too_large"})

        try:
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError
            to, raw = build_message(payload)
        except ValueError as exc:
            return self._send(400, {"error": str(exc) or "bad_payload"})
        except json.JSONDecodeError:
            return self._send(400, {"error": "bad_json"})

        try:
            proc = subprocess.run(
                [SENDMAIL, "-f", FROM_ADDR, "-oi", "--", to],
                input=raw.encode("utf-8"), capture_output=True, timeout=30,
            )
        except Exception as exc:  # noqa: BLE001 - surfaced to the caller, not raised
            return self._send(502, {"error": "sendmail_failed", "detail": str(exc)[:120]})
        if proc.returncode != 0:
            return self._send(502, {"error": "sendmail_rejected", "detail": proc.stderr.decode("utf-8", "replace")[:200]})

        mid = [ln for ln in raw.splitlines() if ln.lower().startswith("message-id:")]
        self._send(200, {"provider_message_id": mid[0].split(":", 1)[1].strip() if mid else ""})


if __name__ == "__main__":
    if not os.path.exists(TOKEN_FILE):
        sys.exit(f"missing {TOKEN_FILE}")
    srv = ThreadingHTTPServer((LISTEN, PORT), Handler)
    print(f"mail shim on http://{LISTEN}:{PORT}  from={FROM_ADDR}  rate={RATE_PER_MIN}/min", flush=True)
    srv.serve_forever()
