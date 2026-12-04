"""Telegram/Bale transport. Never expose credential-bearing URLs in errors."""
from __future__ import annotations

import httpx
from app.core.config import settings


class MessengerDisabled(Exception):
    pass


class MessengerError(Exception):
    def __init__(self, platform: str, method: str, code: int = 0, retry_after: int = 0):
        self.code, self.retry_after = code, min(max(retry_after, 0), 3600)
        super().__init__(f"{platform} {method} failed ({code})")


def _endpoint(platform: str) -> str:
    if platform == "telegram":
        token, base = settings.TG_BOT_TOKEN, settings.TG_API_BASE
    elif platform == "bale":
        token, base = settings.BALE_BOT_TOKEN, settings.BALE_API_BASE
    else:
        raise MessengerDisabled(platform)
    if not token:
        raise MessengerDisabled(f"{platform} bot token not configured")
    return f"{base.rstrip('/')}/bot{token}"


async def call(platform: str, method: str, payload: dict | None = None, *, timeout: float = 35, files=None):
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            if files:
                response = await client.post(_endpoint(platform) + "/" + method, data=payload, files=files)
            else:
                response = await client.post(_endpoint(platform) + "/" + method, json=payload or {})
        data = response.json()
    except (httpx.HTTPError, ValueError):
        raise MessengerError(platform, method) from None
    if not isinstance(data, dict) or data.get("ok") is not True or response.is_error:
        params = data.get("parameters") or {} if isinstance(data, dict) else {}
        retry = params.get("retry_after", 0)
        raise MessengerError(platform, method, int(data.get("error_code") or response.status_code) if isinstance(data, dict) else response.status_code,
                             int(retry) if str(retry).isdigit() else 0)
    return data.get("result")


async def send_message(platform: str, chat_id: str, text: str, reply_markup: dict | None = None) -> None:
    # Telegram has no parse_mode. Bale automatically renders Markdown; neutralise
    # markup metacharacters rather than trust an undocumented parse_mode flag.
    # Exact delivery credentials are additionally supplied as a UTF-8 file.
    if platform == "bale":
        text = text.translate(str.maketrans({"[": "［", "]": "］", "*": "＊", "_": "＿", "`": "｀"}))
    chunks = [text[i:i + 3500] for i in range(0, len(text), 3500)] or ["—"]
    for i, chunk in enumerate(chunks):
        payload = {"chat_id": chat_id, "text": chunk}
        if reply_markup and i == len(chunks) - 1:
            payload["reply_markup"] = reply_markup
        await call(platform, "sendMessage", payload, timeout=20)


async def send_document(platform: str, chat_id: str, data: bytes, name: str, mime: str = "application/octet-stream"):
    return await call(platform, "sendDocument", {"chat_id": chat_id}, files={"document": (name, data, mime)}, timeout=60)


async def download(platform: str, file_id: str, max_size: int = 10 * 1024 * 1024) -> bytes:
    info = await call(platform, "getFile", {"file_id": file_id})
    if info.get("file_size", 0) > max_size:
        raise MessengerError(platform, "getFile", 413)
    path = info.get("file_path", "")
    # Accept only provider-relative paths. Never follow a supplied absolute URL (SSRF).
    if not path or path.startswith(("/", "http:", "https:")) or ".." in path.split("/") or "\\" in path or "?" in path or "#" in path:
        raise MessengerError(platform, "getFile", 400)
    url = _endpoint(platform).replace("/bot", "/file/bot", 1) + "/" + path
    try:
        async with httpx.AsyncClient(timeout=45, follow_redirects=False) as client:
            async with client.stream("GET", url) as r:
                if r.status_code != 200:
                    raise MessengerError(platform, "download", r.status_code)
                content = bytearray()
                async for chunk in r.aiter_bytes():
                    content.extend(chunk)
                    if len(content) > max_size:
                        raise MessengerError(platform, "download", 413)
                return bytes(content)
    except httpx.HTTPError:
        raise MessengerError(platform, "download") from None


async def get_me(platform: str) -> dict:
    return await call(platform, "getMe", timeout=15)
