"""Real SMTP transport verification (stdlib only, no mocks, no provider, no database).

Starts a genuine SMTP server on localhost — a real socket, a real TLS handshake, a real
AUTH exchange — and drives the production adapter in `app.services.email_delivery` against it,
then inspects the bytes that arrived.

Why this exists: `tests/test_smtp_transport.py` replaces `smtplib` with a mock. That proves the
control flow but not that the hand-written SMTP conversation really delivers mail to a
non-Gmail server with a custom From domain. This closes that gap offline.

Run from backend/:
    python -m scripts.verify_smtp_transport
Exit code 0 = every check passed.
"""
from __future__ import annotations

import asyncio
import base64
import os
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="jb-smtp-verify-"))
CERT, KEY = TMP / "cert.pem", TMP / "key.pem"
PORT = 2525  # the only unprivileged port the adapter accepts for STARTTLS

# Trust the throwaway certificate before anything builds a default SSL context.
os.environ["SSL_CERT_FILE"] = str(CERT)

from pydantic import SecretStr                                  # noqa: E402

from app.core.config import settings                            # noqa: E402
from app.services import email_delivery as delivery             # noqa: E402

USER, PASSWORD = "relay-user@relay.example.net", "s3cret-relay-password"
FROM = "JB Store <noreply@shop.example.com>"

ok = failed = 0


def check(name: str, condition: bool, detail: str = "") -> None:
    global ok, failed
    if condition:
        ok += 1
        print(f"  PASS  {name}")
    else:
        failed += 1
        print(f"  FAIL  {name}" + (f"  -> {detail}" if detail else ""))


def configure(**overrides) -> list[str]:
    base = dict(SMTP_HOST="localhost", SMTP_PORT=PORT, SMTP_SECURE=False, SMTP_STARTTLS=True,
                SMTP_USER=USER, SMTP_PASS=SecretStr(PASSWORD), SMTP_FROM=FROM,
                SMTP_FROM_DOMAINS="shop.example.com", SMTP_HELO_HOSTNAME="mail.shop.example.com",
                SITE_URL="https://shop.example.com")
    base.update(overrides)
    for key, value in base.items():
        setattr(settings, key, value)
    return delivery.config_problems()


# --------------------------------------------------------------------------- a real SMTP server
class TestSMTPServer:
    """Minimal but honest ESMTP submission server: STARTTLS, AUTH PLAIN/LOGIN, DATA capture."""

    def __init__(self, port: int, advertise_starttls: bool = True) -> None:
        self.port = port
        self.advertise_starttls = advertise_starttls
        self.messages: list[bytes] = []
        self.auth_attempts: list[str] = []
        self._ctx = ssl.create_default_context(ssl.Purpose.CLIENT_AUTH)
        self._ctx.load_cert_chain(CERT, KEY)
        self._sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self._sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        import time
        for attempt in range(25):  # the previous server may still be releasing the port
            try:
                self._sock.bind(("127.0.0.1", port))
                break
            except OSError:
                if attempt == 24:
                    raise
                time.sleep(0.2)
        self._sock.listen(8)
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._accept_loop, daemon=True)

    def start(self) -> "TestSMTPServer":
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        try:
            self._sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
        try:
            self._sock.close()
        except OSError:
            pass
        self._thread.join(timeout=3)

    def _accept_loop(self) -> None:
        while not self._stop.is_set():
            try:
                conn, _ = self._sock.accept()
            except OSError:
                return
            threading.Thread(target=self._session, args=(conn,), daemon=True).start()

    def _session(self, conn: socket.socket) -> None:
        try:
            self._converse(conn)
        except (OSError, ssl.SSLError, ValueError):
            pass
        finally:
            try:
                conn.close()
            except OSError:
                pass

    def _converse(self, conn: socket.socket) -> None:
        rfile = conn.makefile("rb")

        def say(text: str) -> None:
            conn.sendall((text + "\r\n").encode())

        def readline() -> str:
            line = rfile.readline()
            if not line:
                raise ConnectionError("client closed")
            return line.decode("utf-8", "replace").rstrip("\r\n")

        say("220 mail.shop.example.com ESMTP ready")
        tls = False
        while True:
            line = readline()
            verb, _, rest = line.partition(" ")
            verb = verb.upper()
            if verb in ("EHLO", "HELO"):
                ext = ["250-mail.shop.example.com", "250-8BITMIME", "250-SIZE 10485760", "250-AUTH PLAIN LOGIN"]
                if self.advertise_starttls and not tls:
                    ext.append("250-STARTTLS")
                ext[-1] = ext[-1].replace("-", " ", 1) if ext[-1].startswith("250-") and ext[-1] is ext[-1] else ext[-1]
                for item in ext[:-1]:
                    say(item)
                say(ext[-1].replace("250-", "250 ", 1))
            elif verb == "STARTTLS":
                if not self.advertise_starttls or tls:
                    say("454 TLS not available")
                    continue
                say("220 Ready to start TLS")
                conn = self._ctx.wrap_socket(conn, server_side=True)
                rfile = conn.makefile("rb")
                tls = True
            elif verb == "AUTH":
                mechanism, _, token = rest.partition(" ")
                if mechanism.upper() == "LOGIN":
                    say("334 VXNlcm5hbWU6")
                    user = base64.b64decode(readline()).decode()
                    say("334 UGFzc3dvcmQ6")
                    password = base64.b64decode(readline()).decode()
                else:  # PLAIN
                    if not token:
                        say("334 ")
                        token = readline()
                    parts = base64.b64decode(token).split(b"\x00")
                    user, password = parts[1].decode(), parts[2].decode()
                self.auth_attempts.append(user)
                say("235 2.7.0 Authentication successful" if (user, password) == (USER, PASSWORD)
                    else "535 5.7.8 Authentication credentials invalid")
            elif verb == "MAIL":
                say("250 2.1.0 Sender OK")
            elif verb == "RCPT":
                say("250 2.1.5 Recipient OK")
            elif verb == "DATA":
                say("354 End data with <CR><LF>.<CR><LF>")
                chunks = []
                while True:
                    chunk = rfile.readline()
                    if not chunk:
                        raise ConnectionError("client closed during DATA")
                    if chunk in (b".\r\n", b".\n"):
                        break
                    chunks.append(chunk)
                self.messages.append(b"".join(chunks))
                say("250 2.0.0 Message accepted for delivery")
            elif verb == "RSET":
                say("250 2.0.0 OK")
            elif verb == "QUIT":
                say("221 2.0.0 Bye")
                return
            else:
                say("502 5.5.2 Command not implemented")


def make_certificate() -> None:
    subprocess.run([
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
        "-keyout", str(KEY), "-out", str(CERT), "-subj", "/CN=localhost",
        "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1",
        "-addext", "basicConstraints=critical,CA:TRUE",
    ], check=True, capture_output=True)


def main() -> int:
    make_certificate()

    print("\n[1] Configuration policy (no network)")
    check("a From domain must be allow-listed explicitly",
          "SMTP_FROM domain must be one of SMTP_FROM_DOMAINS" in configure(SMTP_FROM_DOMAINS=""))
    check("relay account may live on a different domain than From", configure() == [], str(configure()))
    check("a non-Gmail host is accepted (was hard-rejected before)", configure() == [])
    check("port 25 (direct-to-MX) is refused", bool(configure(SMTP_PORT=25)))
    check("465 requires implicit TLS", bool(configure(SMTP_PORT=465, SMTP_SECURE=False)))
    check("587 with SMTP_SECURE=true is refused", bool(configure(SMTP_PORT=587, SMTP_SECURE=True)))
    check("plaintext STARTTLS=false is refused", bool(configure(SMTP_STARTTLS=False)))
    check("a spoofed From domain is refused", bool(configure(SMTP_FROM="x <noreply@evil.example.org>")))

    print("\n[2] Live handshake + delivery over STARTTLS (real socket, real TLS, real AUTH)")
    server = TestSMTPServer(PORT).start()
    try:
        configure()
        result = asyncio.run(delivery.check_connection())
        check("check_connection authenticates over verified TLS", result == "smtp_authenticated", result)

        message_id = "<verify-" + os.urandom(6).hex() + "@shop.example.com>"
        returned = delivery._send_sync("customer@example.org", "تأیید ایمیل — JB Store",
                                       "متن ساده", "<p>متن HTML</p>", message_id)
        check("adapter returns the Message-ID it sent", returned == message_id)
        check("server received exactly one message", len(server.messages) == 1, str(len(server.messages)))

        raw = server.messages[0].decode("utf-8", "replace")
        check("From carries the custom domain", "noreply@shop.example.com" in raw)
        check("To is the recipient", "customer@example.org" in raw)
        check("Persian subject survived transport", "تأیید ایمیل" in raw or "=?utf-8?" in raw.lower())
        check("HTML alternative present", "text/html" in raw.lower())
        check("plain-text alternative present", "text/plain" in raw.lower())
        check("relay password never enters the message", PASSWORD not in raw)
        check("Auto-Submitted marker set", "Auto-Submitted: auto-generated" in raw)
        check("single-use Message-ID header emitted", message_id in raw)
        check("AUTH used the relay account", USER in server.auth_attempts)

        print("\n[3] Bad credentials are a definite, non-retryable error")
        configure(SMTP_PASS=SecretStr("wrong-password"))
        try:
            asyncio.run(delivery.check_connection())
            check("wrong password raises", False, "no exception raised")
        except delivery.EmailDeliveryError as exc:
            check("wrong password is reported as an auth error", exc.code == "smtp_authentication", exc.code)
            check("error text leaks no credential", "wrong-password" not in str(exc))
    finally:
        server.stop()

    print("\n[4] A server that does not offer STARTTLS is refused (downgrade protection)")
    plain = TestSMTPServer(PORT, advertise_starttls=False).start()
    try:
        check("config is otherwise valid", configure() == [], str(configure()))
        try:
            asyncio.run(delivery.check_connection())
            check("plaintext-only server is refused", False, "no exception raised")
        except delivery.EmailDeliveryError as exc:
            check("plaintext-only server is refused", exc.code == "smtp_starttls_unavailable", exc.code)
        check("nothing was delivered in plaintext", plain.messages == [])
        check("credentials were never offered to a plaintext server", plain.auth_attempts == [])
    finally:
        plain.stop()

    print(f"\n{'=' * 60}\n  {ok} passed, {failed} failed\n{'=' * 60}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
