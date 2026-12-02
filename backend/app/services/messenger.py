"""Outbound messages to Telegram / Bale (Bale exposes a Telegram-compatible Bot API at tapi.bale.ai)."""
from __future__ import annotations

import httpx

from app.core.config import settings


class MessengerDisabled(Exception):
    pass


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


async def send_message(platform: str, chat_id: str, text: str, reply_markup: dict | None = None) -> None:
    url = _endpoint(platform) + "/sendMessage"
    payload = {"chat_id": chat_id, "text": text[:4000]}
    if reply_markup:
        payload["reply_markup"] = reply_markup
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.post(url, json=payload)
    if resp.status_code >= 400:
        try:
            desc = resp.json().get("description", "")
        except ValueError:
            desc = resp.text[:200]
        raise RuntimeError(f"{platform} sendMessage failed: HTTP {resp.status_code} {desc}")


async def get_me(platform: str) -> dict:
    url = _endpoint(platform) + "/getMe"
    async with httpx.AsyncClient(timeout=10) as client:
        resp = await client.get(url)
    resp.raise_for_status()
    return resp.json().get("result", {})
