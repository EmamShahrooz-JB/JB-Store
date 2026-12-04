"""Private API client with durable, fail-closed mutation receipts.

No claim of exactly-once delivery across an HTTP boundary: a lost response becomes
an uncertain outcome, NEVER an automatic repeat of a charge, broadcast or edit.
"""
from __future__ import annotations
import base64
import json
import hashlib
import httpx
from sqlalchemy.exc import IntegrityError
from app.core.config import settings
from app.core.crypto import encrypt, decrypt
from app.core.database import SessionLocal
from app.models import BotReceipt


class BotError(Exception):
    pass


class UncertainOutcome(BotError):
    pass


def unpack(response):
    if response.get("pending"):
        raise UncertainOutcome("پاسخ قطعی عملیات ثبت نشده است. برای جلوگیری از اجرای دوباره، تکرار خودکار متوقف شد. ابتدا وضعیت را بررسی کنید.")
    if "binary" in response:
        return response
    value = response.get("value", {})
    if response["status"] >= 400 or value.get("ok") is False:
        error = value.get("error", {})
        message = error.get("message", "درخواست ناموفق بود.")
        details = error.get("details")
        if isinstance(details, list):
            message += "\n" + "\n".join(f"{d.get('field', '')}: {d.get('message', '')}" for d in details[:15])
        raise BotError(message)
    return value


class StoreAPI:
    transport = None  # Optional dependency injection for isolated ASGI integration tests.
    def __init__(self, platform: str, update_id: int, state: dict):
        self.platform, self.update_id, self.state = platform, update_id, state

    async def request(self, method: str, path: str, *, json_body=None, params=None, form=None, files=None, admin=False, proof=None, token=None, approval_code=None, extra_headers=None):
        if not path.startswith("/api/v1/") or ".." in path or "?" in path or "#" in path:
            raise BotError("مسیر درخواست معتبر نیست.")
        headers = {}
        if path.startswith("/api/v1/bot/"):
            headers.update({"X-Bot-Token": settings.BOT_INTERNAL_TOKEN, "X-Bot-Platform": self.platform})
        else:
            bearer = token or self.state.get("admin_token" if admin else "token")
            if bearer:
                headers["Authorization"] = f"Bearer {bearer}"
        if extra_headers:
            for key, value in extra_headers.items():
                if key.lower() not in ("authorization", "cookie", "host", "x-bot-token", "x-bot-platform", "x-bot-approval"):
                    headers[key] = value
        if proof:
            headers["X-Bot-Approval"] = proof
        if path == "/api/v1/orders" and method == "POST":
            headers["Idempotency-Key"] = f"bot:{self.platform}:{self.update_id}"
        async with httpx.AsyncClient(timeout=90, base_url=settings.BOT_API_URL, follow_redirects=False, transport=self.transport) as client:
            req = client.build_request(method, path, json=json_body if form is None and files is None else None,
                                       params=params, data=form, files=files, headers=headers)
            # Read multipart now so the approval can cover exactly these bytes.
            body = await req.aread()
            if admin and method not in ("GET", "HEAD", "OPTIONS"):
                if not approval_code:
                    raise BotError("کد تأیید دومرحله‌ای لازم است.")
                from app.bots.security import operation_digest
                approved = await self.post("/bot/admin/approve", json_body={"token": self.state.get("admin_token", ""), "code": approval_code,
                    "digest": operation_digest(method, req.url.path, req.url.query.decode(), body)})
                req.headers["X-Bot-Approval"] = approved["data"]["proof"]
            return await self.send(client, req, body)

    async def send(self, client, req, body):
        mutation = req.method not in ("GET", "HEAD", "OPTIONS") and not req.url.path.startswith("/api/v1/bot/")
        key = f"{self.platform}:{self.update_id}:{req.method}:{hashlib.sha256(req.url.path.encode()).hexdigest()[:24]}"
        fingerprint = hashlib.sha256(str(req.url).encode() + body).hexdigest()
        if mutation:
            async with SessionLocal() as db:
                existing = await db.get(BotReceipt, key)
                if existing:
                    if existing.fingerprint != fingerprint:
                        raise UncertainOutcome("این پیام قبلاً برای عملیات دیگری پردازش شده است؛ وضعیت را بررسی کنید.")
                    return unpack(json.loads(decrypt(existing.response_enc)))
                db.add(BotReceipt(key=key, fingerprint=fingerprint, response_enc=encrypt('{"pending":true}')))
                try:
                    await db.commit()
                except IntegrityError:
                    raise UncertainOutcome("عملیات هم‌اکنون در حال بررسی است؛ تکرار نشد.") from None
        try:
            response = await client.send(req, stream=True)
            try:
                content = bytearray()
                async for chunk in response.aiter_bytes():
                    content.extend(chunk)
                    if len(content) > 10 * 1024 * 1024:
                        raise ValueError("response too large")
                response._content = bytes(content)
            finally:
                await response.aclose()
            if mutation and response.status_code >= 500:
                result = {"pending": True}
            elif response.headers.get("content-type", "").startswith("application/json"):
                result = {"status": response.status_code, "value": response.json()}
            elif response.status_code < 400 and len(response.content) <= 10 * 1024 * 1024:
                import re
                match = re.search(r'filename="?([^";]+)', response.headers.get("content-disposition", ""))
                result = {"status": response.status_code, "binary": base64.b64encode(response.content).decode(), "mime": response.headers.get("content-type", "application/octet-stream"), "name": match.group(1) if match else "result.bin"}
            else:
                result = {"status": max(502, response.status_code), "value": {"ok": False, "error": {"message": "پاسخ سرور معتبر نیست یا فایل بیش از حد بزرگ است."}}}
        except (httpx.HTTPError, ValueError):
            if mutation:
                raise UncertainOutcome("ارتباط هنگام عملیات قطع شد؛ نتیجه نامشخص است. ابتدا وضعیت حساب یا سفارش را بررسی کنید؛ عملیات خودکار تکرار نمی‌شود.") from None
            raise BotError("ارتباط با فروشگاه برقرار نشد. کمی بعد دوباره تلاش کنید.") from None
        if result.get("status") == 401:
            for field in ("token", "token_until", "admin_token", "admin_until"):
                self.state.pop(field, None)
        if mutation:
            async with SessionLocal() as db:
                receipt = await db.get(BotReceipt, key)
                receipt.response_enc = encrypt(json.dumps(result, ensure_ascii=False))
                await db.commit()
        return unpack(result)

    async def get(self, path, **kwargs):
        return await self.request("GET", "/api/v1" + path, **kwargs)

    async def post(self, path, **kwargs):
        return await self.request("POST", "/api/v1" + path, **kwargs)
