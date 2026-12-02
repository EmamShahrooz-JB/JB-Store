"""Pluggable AI assistant (OpenAI-compatible chat API). Read-only helper: it never executes financial or
administrative actions — it only returns text suggestions that a human must act on."""
from __future__ import annotations

import logging

import httpx

from app.core.config import settings
from app.core.errors import AppError, FeatureDisabled

logger = logging.getLogger("ai")
SYSTEM = ("تو دستیار فروشگاه JB Store هستی. به فارسی، کوتاه و دقیق پاسخ بده. هرگز درباره انجام عملیات مالی، "
          "بازپرداخت یا تغییر سفارش قول نده؛ فقط راهنمایی کن و در صورت نیاز کاربر را به پشتیبانی انسانی ارجاع بده.")
TICKET_CATEGORIES = ["payment", "order", "account", "technical", "general"]


def enabled() -> bool:
    return settings.ai_enabled


async def chat(messages: list[dict], max_tokens: int = 600) -> str:
    if not enabled():
        raise FeatureDisabled("ماژول هوش مصنوعی فعال نیست (AI_PROVIDER / AI_API_KEY تنظیم نشده).", code="ai_disabled")
    if settings.AI_PROVIDER.lower() not in ("openai", "openai_compatible"):
        raise FeatureDisabled(f"ارائه‌دهنده AI پشتیبانی نمی‌شود: {settings.AI_PROVIDER}", code="ai_disabled")
    try:
        async with httpx.AsyncClient(timeout=40) as client:
            resp = await client.post(f"{settings.AI_BASE_URL.rstrip('/')}/chat/completions",
                                     headers={"Authorization": f"Bearer {settings.AI_API_KEY}"},
                                     json={"model": settings.AI_MODEL, "messages": [{"role": "system", "content": SYSTEM}, *messages],
                                           "max_tokens": max_tokens, "temperature": 0.3})
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"].strip()
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        logger.warning("ai request failed", extra={"extra_data": {"error": exc.__class__.__name__}})
        raise AppError("پاسخ از سرویس هوش مصنوعی دریافت نشد.", code="ai_error", status_code=502) from exc


async def classify_ticket(subject: str, body: str) -> str | None:
    if not enabled():
        return None
    try:
        out = await chat([{"role": "user", "content": f"دسته این تیکت را فقط با یکی از کلمات {', '.join(TICKET_CATEGORIES)} پاسخ بده.\nموضوع: {subject}\nمتن: {body[:1500]}"}], 10)
    except AppError:
        return None
    word = out.strip().lower().split()[0] if out.strip() else ""
    return word if word in TICKET_CATEGORIES else None


async def summarize_conversation(lines: list[str]) -> str:
    return await chat([{"role": "user", "content": "این مکالمه پشتیبانی را در حداکثر ۵ خط خلاصه کن و اقدام پیشنهادی بعدی را بنویس:\n" + "\n".join(lines)[:6000]}])


async def answer_customer(question: str, catalog_hint: str) -> str:
    return await chat([{"role": "user", "content": f"اطلاعات محصولات: {catalog_hint[:3000]}\nسؤال مشتری: {question[:1000]}"}], 400)


async def sales_report(stats_text: str) -> str:
    return await chat([{"role": "user", "content": "بر اساس داده‌های زیر یک گزارش مدیریتی کوتاه با نکات کلیدی، ریسک‌ها و پیشنهادها بنویس:\n" + stats_text[:6000]}], 900)
