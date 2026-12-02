#!/usr/bin/env python3
"""Build a Google Colab notebook that embeds the JB-Store source code as raw text and serves it,
read-only, on a temporary TryCloudflare domain.  The site itself is NOT run.

    python3 tools/build_colab_notebook.py            # -> colab/JB-Store-raw-code.ipynb

Each source file becomes one `%%writefile` cell (exact, unescaped content), so the code stays readable
and editable inside Colab.  Secrets and generated artefacts are never included (see EXCLUDE_*).
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

PROJECT = Path(__file__).resolve().parents[1]
OUT = PROJECT / "colab" / "JB-Store-raw-code.ipynb"
COLAB_ROOT = "/content/jb-store-src"
PORT = 8765
# Address layout identical to raw.githubusercontent.com: /<OWNER>/<REPO>/refs/heads/<BRANCH>/<path>
OWNER, REPO, BRANCH = "jb-store", "JB-Store", "main"

EXCLUDE_DIRS = {"node_modules", ".next", ".venv", "venv", "__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache",
                "var", "uploads", "colab", ".git", "dist", "build", "out", "coverage", ".turbo"}
EXCLUDE_FILE_RE = re.compile(
    r"(^|/)\.env($|\.(?!example$))"        # .env, .env.local … (only .env.example is allowed)
    r"|\.(pem|key|p12|pfx|crt|sqlite3?|db|dump|gpg|log|pyc|tsbuildinfo)$"
    r"|(^|/)package-lock\.json$|(^|/)next-env\.d\.ts$|(^|/)dev_totp_secrets"
)
# Last line of defence: refuse to build if anything that looks like a live secret slipped in.
SECRET_RE = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\b\d{8,10}:[A-Za-z0-9_-]{30,}\b|\bsk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}"
)
ORDER = ["frontend", "backend", "bots", "infrastructure", "docs"]


def collect() -> list[Path]:
    files = []
    for p in sorted(PROJECT.rglob("*")):
        rel = p.relative_to(PROJECT)
        if not p.is_file() or any(part in EXCLUDE_DIRS for part in rel.parts[:-1]) or rel.parts[0] == "tools":
            continue
        if EXCLUDE_FILE_RE.search(rel.as_posix()):
            continue
        files.append(p)
    rank = lambda p: (ORDER.index(p.relative_to(PROJECT).parts[0]) if p.relative_to(PROJECT).parts[0] in ORDER else 99,  # noqa: E731
                      p.relative_to(PROJECT).as_posix())
    return sorted(files, key=rank)


def md(text: str) -> dict:
    return {"cell_type": "markdown", "metadata": {}, "source": _lines(text)}


def code(text: str, title: str | None = None, hide: bool = False) -> dict:
    meta: dict = {}
    if title:
        meta["id"] = re.sub(r"[^A-Za-z0-9_-]", "_", title)[:60]
    if hide:
        meta["cellView"] = "form"
    return {"cell_type": "code", "execution_count": None, "metadata": meta, "outputs": [], "source": _lines(text)}


def _lines(text: str) -> list[str]:
    parts = text.split("\n")
    return [l + "\n" for l in parts[:-1]] + ([parts[-1]] if parts[-1] else [])


SERVER = r'''
"""Read-only raw file server for JB-Store — behaves like raw.githubusercontent.com (stdlib only).

URL:  /<OWNER>/<REPO>/refs/heads/<BRANCH>/<path>   (also /<OWNER>/<REPO>/<BRANCH>/<path>)
"""
import hashlib, json, os, sys, time, urllib.parse
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve()
PORT = int(sys.argv[2])
OWNER, REPO, BRANCH = sys.argv[3], sys.argv[4], sys.argv[5].strip("/")
PREFIX = f"/{OWNER}/{REPO}/refs/heads/{BRANCH}/"
SHORT_PREFIX = f"/{OWNER}/{REPO}/{BRANCH}/"


def all_files(prefix=""):
    return [r for r in (p.relative_to(ROOT).as_posix() for p in sorted(ROOT.rglob("*")) if p.is_file()) if r.startswith(prefix)]


def resolve(rel):
    if not rel or rel.endswith("/") or any(seg in ("", ".", "..") for seg in rel.split("/")):
        return None
    p = (ROOT / rel).resolve()
    return p if ROOT in p.parents and p.is_file() else None


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s\n" % (fmt % args))

    def send_response(self, code, message=None):          # no "Server:" header, just like GitHub raw
        self.log_request(code)
        self.send_response_only(code, message)
        self.send_header("Date", formatdate(usegmt=True))

    def base(self):
        host = self.headers.get("X-Forwarded-Host") or self.headers.get("Host") or f"127.0.0.1:{PORT}"
        https = self.headers.get("X-Forwarded-Proto") == "https" or host.endswith("trycloudflare.com")
        return ("https://" if https else "http://") + host

    def raw_url(self, rel):
        return self.base() + PREFIX + urllib.parse.quote(rel)

    def send(self, status, body, etag=None, extra=None):
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(status)
        self.send_header("Cache-Control", "max-age=300")
        self.send_header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        if etag:
            self.send_header("ETag", f'"{etag}"')
        self.send_header("Strict-Transport-Security", "max-age=31536000")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "deny")
        self.send_header("X-XSS-Protection", "1; mode=block")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Vary", "Authorization,Accept-Encoding")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cross-Origin-Resource-Policy", "cross-origin")
        self.send_header("Expires", formatdate(time.time() + 300, usegmt=True))
        self.send_header("X-Robots-Tag", "noindex, nofollow")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD" and status != 304:
            self.wfile.write(data)

    def not_found(self):
        return self.send(404, "404: Not Found")

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        path = urllib.parse.unquote(u.path)
        prefix = (urllib.parse.parse_qs(u.query).get("prefix") or [""])[0].lstrip("/")

        for pre in (PREFIX, SHORT_PREFIX):
            if path.startswith(pre):
                p = resolve(path[len(pre):])
                if p is None:
                    return self.not_found()
                data = p.read_bytes()
                etag = hashlib.sha256(data).hexdigest()
                if self.headers.get("If-None-Match", "").strip() in (f'"{etag}"', f'W/"{etag}"'):
                    return self.send(304, b"", etag)
                rng = self.headers.get("Range", "")
                if rng.startswith("bytes=") and "," not in rng:
                    a, _, b = rng[6:].partition("-")
                    try:
                        n = len(data)
                        start, end = (int(a), int(b) if b else n - 1) if a else (max(0, n - int(b)), n - 1)
                        end = min(end, n - 1)
                    except ValueError:
                        start, end = 1, 0
                    if start > end:
                        return self.send(416, b"", None, {"Content-Range": f"bytes */{len(data)}"})
                    return self.send(206, data[start:end + 1], etag, {"Content-Range": f"bytes {start}-{end}/{len(data)}"})
                return self.send(200, data, etag)

        # helper listings (plain text, like the rest)
        if path in ("/", "/files.txt"):
            return self.send(200, "\n".join(self.raw_url(f) for f in all_files(prefix)) + "\n")
        if path == "/files.json":
            items = []
            for f in all_files(prefix):
                b = (ROOT / f).read_bytes()
                items.append({"path": f, "bytes": len(b), "sha256": hashlib.sha256(b).hexdigest(), "url": self.raw_url(f)})
            body = json.dumps({"owner": OWNER, "repo": REPO, "branch": BRANCH, "count": len(items), "files": items},
                              ensure_ascii=False, indent=1)
            return self.send(200, body)
        if path == "/tree.txt":
            return self.send(200, "\n".join(all_files(prefix)) + "\n")
        if path == "/all.txt":
            return self.send(200, "".join(f"===== {f} =====\n{(ROOT / f).read_text('utf-8', 'replace')}\n" for f in all_files(prefix)))
        if path == "/robots.txt":
            return self.send(200, "User-agent: *\nDisallow: /\n")
        return self.not_found()


if __name__ == "__main__":
    os.chdir(ROOT)
    ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
'''


def build() -> dict:
    files = collect()
    rels = [f.relative_to(PROJECT).as_posix() for f in files]
    texts = {}
    for f, rel in zip(files, rels):
        try:
            t = f.read_text("utf-8")
        except UnicodeDecodeError:
            sys.exit(f"binary file not supported in raw notebook: {rel}")
        if SECRET_RE.search(t):
            sys.exit(f"refusing to build: possible secret in {rel}")
        if not re.fullmatch(r"[A-Za-z0-9_./()\[\]@+-]+", rel):
            sys.exit(f"unsafe path for %%writefile: {rel}")
        t = t.replace("\r\n", "\n")
        # IPython guarantees the cell ends with exactly one newline, so normalise to that (empty files stay empty).
        texts[rel] = t.rstrip("\n") + "\n" if t.strip("\n") else ""
    total = sum(len(t.encode()) for t in texts.values())
    digest = hashlib.sha256("".join(f"{k}\0{texts[k]}" for k in sorted(texts)).encode()).hexdigest()[:12]
    built = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    counts: dict[str, int] = {}
    for r in rels:
        counts[r.split("/")[0]] = counts.get(r.split("/")[0], 0) + 1

    cells = [md(f"""# JB-Store — کد منبع خام روی دامنه موقت TryCloudflare

این نوت‌بوک **سایت را اجرا نمی‌کند**؛ فقط کدهای منبع پروژه را (به‌صورت خام و دست‌نخورده) روی یک دامنه موقت
`*.trycloudflare.com` به‌صورت **فقط‌خواندنی** در دسترس قرار می‌دهد.

**روش استفاده:** منوی `Runtime → Run all` (یا `Ctrl+F9`). در انتهای اجرا، آدرس دامنه در خروجی سلول «۳» چاپ می‌شود.

| مسیر | محتوا |
|---|---|
| `/{OWNER}/{REPO}/refs/heads/{BRANCH}/<path>` | **محتوای خام هر فایل — دقیقاً مثل `raw.githubusercontent.com`** (مثلاً `.../refs/heads/{BRANCH}/.env.example`) |
| `/{OWNER}/{REPO}/{BRANCH}/<path>` | شکل کوتاه همان آدرس (GitHub هم پشتیبانی می‌کند) |
| `/` یا `/files.txt` | فهرست آدرس خام همه فایل‌ها (یک آدرس در هر خط) |
| `/files.json` | فهرست فایل‌ها با حجم، SHA-256 و آدرس |
| `/tree.txt` | فهرست مسیر فایل‌ها |
| `/all.txt` | همه فایل‌ها پشت سر هم در یک فایل؛ با `?prefix=frontend/` فقط یک بخش |

- نسخه: `{digest}` · ساخته‌شده: {built} · {len(rels)} فایل · {total/1024:.0f} KB
- بخش‌ها: {" · ".join(f"`{k}` ({v})" for k, v in counts.items())}
- فایل‌های محرمانه (`.env`، کلیدها، رمزهای TOTP، پوشه `backend/var`) و فایل‌های ساختنی (`node_modules`، `.next`، `package-lock.json`) **عمداً** در این نوت‌بوک نیستند.

> ⚠️ هر کسی که آدرس را داشته باشد می‌تواند کد را ببیند. آدرس فقط تا زمانی که این جلسه Colab باز است کار می‌کند؛
> برای قطع دسترسی، سلول «توقف» در انتهای نوت‌بوک را اجرا کنید یا Runtime را ببندید.
"""),
             md("## ۱) ساخت پوشه‌ها"),
             code(f"""# پوشه‌های پروژه را می‌سازد (فایل‌های قبلی همین پوشه پاک می‌شوند تا نسخه دقیقاً همین نوت‌بوک باشد).
import os, shutil
ROOT = "{COLAB_ROOT}"
shutil.rmtree(ROOT, ignore_errors=True)
DIRS = {json.dumps(sorted({str(Path(r).parent.as_posix()) for r in rels if "/" in r}), ensure_ascii=False, indent=1)}
for d in DIRS:
    os.makedirs(os.path.join(ROOT, d), exist_ok=True)
os.makedirs(ROOT, exist_ok=True)
print(f"✓ {{len(DIRS)}} پوشه در {{ROOT}} ساخته شد.")""", "make_dirs"),
             md(f"## ۲) کدهای منبع ({len(rels)} فایل)\nهر سلول یک فایل را دقیقاً با همان محتوا می‌نویسد. می‌توانید هر سلول را ویرایش و دوباره اجرا کنید؛ "
                "سرور همیشه آخرین نسخه روی دیسک را نمایش می‌دهد.")]
    current = None
    for rel in rels:
        top = rel.split("/")[0] if "/" in rel else "(root)"
        if top != current:
            current = top
            cells.append(md(f"### `{top}/` — {counts.get(top, 0) if top != '(root)' else sum(1 for r in rels if '/' not in r)} فایل"))
        if not texts[rel]:  # %%writefile refuses an empty body
            cells.append(code(f'open("{COLAB_ROOT}/{rel}", "w").close()  # فایل خالی: {rel}'))
            continue
        cells.append(code(f"%%writefile {COLAB_ROOT}/{rel}\n{texts[rel][:-1]}"))  # IPython re-adds the final newline

    cells += [
        md("## ۳) راه‌اندازی سرور فقط‌خواندنی و دامنه موقت TryCloudflare"),
        code(f"""# بررسی سلامت فایل‌ها + اجرای سرور فایل (فقط روی 127.0.0.1) + تونل موقت Cloudflare (بدون نیاز به حساب کاربری)
import hashlib, os, re, subprocess, sys, time, urllib.request
from pathlib import Path

ROOT, PORT = "{COLAB_ROOT}", {PORT}
# ساختار آدرس مثل raw.githubusercontent.com — در صورت تمایل تغییر دهید:  /<OWNER>/<REPO>/refs/heads/<BRANCH>/<path>
OWNER, REPO, BRANCH = "{OWNER}", "{REPO}", "{BRANCH}"
EXPECTED_FILES, EXPECTED_DIGEST = {len(rels)}, "{digest}"

# --- ۱. بررسی این‌که همه فایل‌ها نوشته شده‌اند (اگر سلولی اجرا نشده باشد اینجا معلوم می‌شود)
names = sorted(p.relative_to(ROOT).as_posix() for p in Path(ROOT).rglob("*") if p.is_file())
digest = hashlib.sha256("".join(f"{{n}}\\0{{Path(ROOT, n).read_text('utf-8')}}" for n in names).encode()).hexdigest()[:12]
if len(names) != EXPECTED_FILES:
    print(f"⚠️ تعداد فایل‌ها {{len(names)}} است ولی باید {{EXPECTED_FILES}} باشد — همه سلول‌ها را اجرا کنید (Runtime → Run all).")
elif digest != EXPECTED_DIGEST:
    print(f"ℹ️ {{len(names)}} فایل آماده است (برخی فایل‌ها در Colab ویرایش شده‌اند؛ نسخه: {{digest}}).")
else:
    print(f"✓ {{len(names)}} فایل سالم و دقیقاً مطابق نسخه {{EXPECTED_DIGEST}}.")

# --- ۲. سرور فایل
SERVER_CODE = {SERVER!r}
Path("/content/jb_raw_server.py").write_text(SERVER_CODE, encoding="utf-8")
subprocess.run(["pkill", "-f", "jb_raw_server.py"], check=False)
subprocess.run(["pkill", "-f", "cloudflared tunnel"], check=False)
time.sleep(1)
srv_log = open("/content/jb_raw_server.log", "w")
subprocess.Popen([sys.executable, "/content/jb_raw_server.py", ROOT, str(PORT), OWNER, REPO, BRANCH], stdout=srv_log, stderr=srv_log, start_new_session=True)
for _ in range(40):
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{{PORT}}/files.txt", timeout=2).read()
        break
    except Exception:
        time.sleep(0.25)
else:
    raise SystemExit("❌ سرور فایل بالا نیامد؛ /content/jb_raw_server.log را ببینید.")
print(f"✓ سرور فایل روی 127.0.0.1:{{PORT}} فعال شد.")

# --- ۳. cloudflared (نسخه رسمی از GitHub کلودفلر)
CF = "/content/cloudflared"
if not os.path.exists(CF):
    urllib.request.urlretrieve("https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64", CF)
    os.chmod(CF, 0o755)
print(subprocess.run([CF, "--version"], capture_output=True, text=True).stdout.strip())
def start_tunnel():
    # quick tunnel → (url, None) or (None, reason); detects early exit (e.g. 429) instead of waiting
    log_path = Path("/content/cloudflared.log")
    log = open(log_path, "w")
    proc = subprocess.Popen([CF, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{{PORT}}"],
                            stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(120):
        text = log_path.read_text(errors="ignore")
        m = re.search(r"https://[a-z0-9-]+\\.trycloudflare\\.com", text)
        if m:
            return m.group(0), None
        if proc.poll() is not None:
            return None, ("429" if "429" in text else "exit")
        time.sleep(0.5)
    proc.kill()
    return None, "timeout"

URL, why = None, None
for attempt, wait in enumerate((0, 15, 30, 60, 90), 1):
    if wait:
        print(f"⏳ Cloudflare فعلاً تونل جدید نمی‌دهد ({{why}})؛ تلاش دوباره {{attempt}}/5 پس از {{wait}} ثانیه…")
        time.sleep(wait)
    URL, why = start_tunnel()
    if URL:
        break
if not URL:
    print(Path("/content/cloudflared.log").read_text(errors="ignore")[-2000:])
    raise SystemExit("❌ آدرس TryCloudflare دریافت نشد (احتمالاً محدودیت موقت Cloudflare). چند دقیقه بعد همین سلول را دوباره اجرا کنید.")
Path("/content/tunnel_url.txt").write_text(URL)

# --- ۴. صبر تا دامنه جدید در DNS فعال شود
ok = False
for _ in range(45):
    try:
        req = urllib.request.Request(URL + "/files.txt", headers={{"User-Agent": "jb-raw-check"}})
        ok = urllib.request.urlopen(req, timeout=8).status == 200
        if ok:
            break
    except Exception:
        time.sleep(2)

print()
print("=" * 70)
print("🌐 دامنه موقت:", URL)
print("=" * 70)
RAW = f"{{URL}}/{{OWNER}}/{{REPO}}/refs/heads/{{BRANCH}}"
print("آدرس پایه خام :", RAW + "/<path>")
print("نمونه         :", RAW + "/.env.example")
print("نمونه         :", RAW + "/frontend/src/app/layout.tsx")
print("همه آدرس‌ها    :", URL + "/files.txt")
print("وضعیت         :", "✓ از اینترنت در دسترس است" if ok else "⏳ دامنه ساخته شد؛ ممکن است ۱–۲ دقیقه طول بکشد تا در DNS فعال شود")
print("\\nتا وقتی این جلسه Colab باز است آدرس کار می‌کند. برای قطع، سلول «توقف» را اجرا کنید.")""", "start_tunnel"),
        md("## وضعیت (اختیاری)"),
        code("""# نمایش آدرس فعلی و چند خط آخر لاگ‌ها
import subprocess
from pathlib import Path
print("آدرس:", Path("/content/tunnel_url.txt").read_text() if Path("/content/tunnel_url.txt").exists() else "—")
for name in ("jb_raw_server.py", "cloudflared tunnel"):
    alive = subprocess.run(["pgrep", "-f", name], capture_output=True).returncode == 0
    print(f"{name:20} {'فعال ✓' if alive else 'متوقف ✗'}")
print("\\n--- آخرین درخواست‌ها ---")
print("\\n".join(Path("/content/jb_raw_server.log").read_text(errors="ignore").splitlines()[-15:]))""", "status"),
        md("## توقف"),
        code("""# قطع دامنه و سرور (آدرس فعلی دیگر کار نمی‌کند؛ با اجرای دوباره سلول ۳ یک آدرس جدید ساخته می‌شود)
import subprocess
subprocess.run(["pkill", "-f", "cloudflared tunnel"], check=False)
subprocess.run(["pkill", "-f", "jb_raw_server.py"], check=False)
print("✓ تونل و سرور متوقف شدند.")""", "stop"),
    ]
    return {"cells": cells, "metadata": {"colab": {"provenance": [], "toc_visible": True, "name": OUT.name},
                                         "kernelspec": {"name": "python3", "display_name": "Python 3"},
                                         "language_info": {"name": "python"}},
            "nbformat": 4, "nbformat_minor": 0}, len(rels), total, digest


if __name__ == "__main__":
    nb, n, total, digest = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(nb, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"✓ {OUT.relative_to(PROJECT)} — {n} files, {total/1024:.0f} KB of code, version {digest}, "
          f"{OUT.stat().st_size/1024:.0f} KB notebook, {len(nb['cells'])} cells")
