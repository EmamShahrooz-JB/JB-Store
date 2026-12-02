"""Supplier webhooks (irMarket Buyer API).

irMarket POSTs an order snapshot on every state change, signed with HMAC-SHA256(secret, body) in X-Signature.
The payload is only a *trigger*: we never trust its contents for delivery — a verified call schedules an
immediate status poll, which re-reads the order through the authenticated API (same path as periodic polling).
The signing secret is returned once at registration and stored encrypted (Fernet) in providers.config.
"""
from __future__ import annotations

import json
import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.crypto import decrypt, encrypt
from app.core.errors import FeatureDisabled, NotFound
from app.models import OrderItem, Provider
from app.providers.base import ProviderError
from app.providers.irmarket import verify_signature
from app.providers.registry import get_provider
from app.services import jobs

logger = logging.getLogger("provider_webhooks")
WEBHOOK_PATH = "/api/v1/providers/{code}/webhook"


def webhook_url(code: str) -> str:
    return settings.callback_base + WEBHOOK_PATH.format(code=code)


async def _row(db: AsyncSession, code: str) -> Provider:
    row = (await db.execute(select(Provider).where(Provider.code == code))).scalar_one_or_none()
    if not row:
        raise NotFound("تأمین‌کننده یافت نشد.")
    return row


def _impl(code: str):
    impl = get_provider(code)
    if impl is None or not impl.enabled or not hasattr(impl, "register_webhook"):
        raise FeatureDisabled(f"تأمین‌کننده {code} پیکربندی نشده یا از وبهوک پشتیبانی نمی‌کند.", code="provider_disabled")
    return impl


async def register(db: AsyncSession, code: str) -> str:
    row, impl = await _row(db, code), _impl(code)
    url = webhook_url(code)
    if not url.startswith("https://"):
        raise FeatureDisabled("برای وبهوک، آدرس عمومی HTTPS لازم است (API_PUBLIC_URL یا SITE_URL).", code="webhook_needs_https")
    try:
        secret = await impl.register_webhook(url)
    except ProviderError as exc:
        raise FeatureDisabled(f"ثبت وبهوک ناموفق بود: {exc}", code="provider_error") from exc
    row.config = {**(row.config or {}), "webhook_url": url, "webhook_secret_enc": encrypt(secret)}
    return url


async def remove(db: AsyncSession, code: str) -> bool:
    row, impl = await _row(db, code), _impl(code)
    try:
        removed = await impl.remove_webhook()
    except ProviderError as exc:
        raise FeatureDisabled(f"حذف وبهوک ناموفق بود: {exc}", code="provider_error") from exc
    cfg = dict(row.config or {})
    cfg.pop("webhook_url", None)
    cfg.pop("webhook_secret_enc", None)
    row.config = cfg
    return removed


def _secret(row: Provider) -> str:
    enc = (row.config or {}).get("webhook_secret_enc")
    if enc:
        try:
            return decrypt(enc)
        except ValueError:
            logger.error("webhook secret cannot be decrypted (APP_SECRET/ENCRYPTION key changed?)")
    return settings.IRMARKET_WEBHOOK_SECRET if row.code == "irmarket" else ""


async def handle(db: AsyncSession, code: str, body: bytes, signature: str | None) -> bool:
    """Returns False when the signature is invalid. Valid calls for unknown orders are acknowledged and ignored."""
    row = (await db.execute(select(Provider).where(Provider.code == code))).scalar_one_or_none()
    if row is None or not verify_signature(_secret(row), body, signature):
        return False
    try:
        data = json.loads(body)
    except ValueError:
        return True
    ext_id = data.get("order_id") if isinstance(data, dict) else None
    if ext_id is None:
        return True
    order_id = (await db.execute(select(OrderItem.order_id).where(
        OrderItem.provider_id == row.id, OrderItem.provider_order_id == str(ext_id)).limit(1))).scalar_one_or_none()
    if order_id is not None:
        await jobs.enqueue(db, "check_provider_order", {"order_id": order_id}, unique_key=f"poll-now:{order_id}")
        logger.info("provider webhook", extra={"extra_data": {"provider": code, "order_id": order_id,
                                                               "reason": str(data.get("reason", ""))[:40]}})
    return True
