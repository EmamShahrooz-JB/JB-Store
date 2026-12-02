"""IRMarket supplier adapter — irMarket Buyer API v1.

Official contract: https://api.irmarket.store/buyer/docs (OpenAPI: /buyer/openapi.json)
  * Auth: ``X-API-Key: anb_…`` header (never logged, never returned to clients).
  * GET  /api/buyer/products            → {"products": [ProductItem…]}   (whole catalogue, no paging)
  * GET  /api/buyer/products/{id}       → {"product": ProductItem}
  * GET  /api/buyer/balance             → {"balance_usd": 12.3}
  * GET  /api/buyer/me                  → key prefix, discount %, lanes, daily cap…
  * POST /api/buyer/purchase            → OrderResponse  (idempotency_key ⇒ a retry never charges twice)
  * GET  /api/buyer/orders/{id}         → OrderResponse  (delivered | processing | failed | cancelled)
  * POST /api/buyer/webhook             → {"url", "secret"}  (HMAC-SHA256(secret, body) in X-Signature)
  * Errors: {"detail": "..."}; 401 key, 402 balance/daily cap, 403 lane, 404, 409 stock, 400/422 input, 429 rate.

Prices are in USD. irMarket publishes no exchange rates, so get_rates() returns {} and the Toman rate is
managed in the admin panel. SMM services (pricing_unit = per_1000, ordered in raw units) and OTP numbers
(interactive: phone first, code later) do not fit the store's one-shot delivery flow and are skipped on sync.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import re
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx

from app.core.config import Settings, settings as default_settings
from app.core.logging import redact
from app.providers.base import (
    BaseProvider, ProviderDisabled, ProviderOrderResult, ProviderProductData, ProviderRejected, ProviderUnavailable,
)

logger = logging.getLogger("provider.irmarket")

# irMarket order status → internal provider status
STATUS_MAP = {"delivered": "completed", "processing": "processing", "failed": "failed", "cancelled": "failed"}

# Customer-input keys (admin-defined required_fields) → purchase body fields
_EMAIL_KEYS = re.compile(r"e-?mail|ایمیل", re.I)
_PASSWORD_KEYS = re.compile(r"pass(word)?|رمز", re.I)
_LINK_KEYS = re.compile(r"link|url|لینک", re.I)
_COMMENT_KEYS = re.compile(r"comment|نظر|کامنت", re.I)

_ERROR_FA = {
    401: "کلید API آی‌آر مارکت نامعتبر یا باطل شده است",
    402: "موجودی کیف پول آی‌آر مارکت کافی نیست یا سقف خرید روزانه کلید پر شده است",
    403: "این کلید اجازه خرید این دسته از محصولات را ندارد",
    404: "محصول یا سفارش در آی‌آر مارکت یافت نشد",
    409: "موجودی این محصول در آی‌آر مارکت کافی نیست",
    400: "اطلاعات سفارش برای آی‌آر مارکت ناقص یا نامعتبر است",
    422: "اطلاعات سفارش برای آی‌آر مارکت نامعتبر است",
}


def _dec(v) -> Decimal | None:
    if v in (None, ""):
        return None
    try:
        return Decimal(str(v))
    except (InvalidOperation, ValueError):
        return None


def _detail(body: Any) -> str:
    if isinstance(body, dict):
        d = body.get("detail")
        if isinstance(d, list):  # FastAPI validation error list
            return "; ".join(str(x.get("msg", x)) if isinstance(x, dict) else str(x) for x in d)[:300]
        if d:
            return str(d)[:300]
    return ""


def verify_signature(secret: str, body: bytes, signature: str | None) -> bool:
    """X-Signature = HMAC-SHA256(secret, raw body). Accepts bare hex or a ``sha256=`` prefix."""
    if not secret or not signature:
        return False
    sig = signature.strip()
    if sig.lower().startswith("sha256="):
        sig = sig[7:]
    expected = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig.lower())


class IRMarketProvider(BaseProvider):
    code = "irmarket"
    name = "IRMarket"

    def __init__(self, cfg: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None):
        self.cfg = cfg or default_settings
        self._transport = transport

    @property
    def enabled(self) -> bool:
        return self.cfg.irmarket_enabled

    def _headers(self) -> dict:
        scheme = (self.cfg.IRMARKET_API_KEY_SCHEME or "").strip()
        value = f"{scheme} {self.cfg.IRMARKET_API_KEY}" if scheme else self.cfg.IRMARKET_API_KEY
        return {self.cfg.IRMARKET_API_KEY_HEADER or "X-API-Key": value, "Accept": "application/json"}

    async def _request(self, method: str, path: str, **kwargs) -> Any:
        if not self.enabled:
            raise ProviderDisabled("IRMarket is not configured (IRMARKET_API_KEY)")
        url = self.cfg.IRMARKET_API_BASE_URL.rstrip("/") + "/" + path.lstrip("/")
        try:
            async with httpx.AsyncClient(timeout=self.cfg.IRMARKET_TIMEOUT_SECONDS, transport=self._transport) as client:
                resp = await client.request(method, url, headers=self._headers(), **kwargs)
        except (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError) as exc:
            raise ProviderUnavailable(f"IRMarket connection error: {exc.__class__.__name__}") from exc
        try:
            body = resp.json()
        except ValueError:
            body = {"detail": resp.text[:300]}
        code = resp.status_code
        if code < 400:
            if isinstance(body, dict) and body.get("success") is False:
                raise ProviderRejected(f"IRMarket error: {_detail(body) or 'unknown'}", raw=redact(body))
            return body
        detail = _detail(body)
        msg = _ERROR_FA.get(code, f"خطای آی‌آر مارکت (HTTP {code})") + (f" — {detail}" if detail else "")
        raw = redact(body) if isinstance(body, dict) else {}
        # Retryable: outages, rate limit, and states an admin can fix (top up the wallet / fix the key) —
        # the order engine retries with back-off and only fails + refunds after max attempts.
        if code >= 500 or code in (401, 402, 408, 429):
            raise ProviderUnavailable(msg, raw=raw)
        raise ProviderRejected(msg, raw=raw)

    # ------------------------------------------------------------------ catalogue
    @staticmethod
    def is_supported(d: dict) -> bool:
        """Only one-shot 'unit' products fit the store flow (SMM is per-1000 raw units; OTP is interactive)."""
        return str(d.get("pricing_unit") or "unit") == "unit"

    def _product(self, d: dict) -> ProviderProductData:
        stock = d.get("stock")
        return ProviderProductData(
            external_id=str(d.get("id")),
            title=str(d.get("name_fa") or d.get("name") or "بدون عنوان")[:255],
            cost_price=_dec(d.get("price_usd")),
            currency="USD",
            in_stock=bool(d.get("in_stock", stock is None or (isinstance(stock, int) and stock > 0))),
            stock=stock if isinstance(stock, int) else None,
            category_external_id=(str(d.get("category"))[:128] if d.get("category") else None),
            raw=redact(d),
        )

    async def list_categories(self) -> list[dict]:
        products = (await self._request("GET", self.cfg.IRMARKET_PRODUCTS_ENDPOINT)).get("products") or []
        seen: dict[str, dict] = {}
        for p in products:
            if isinstance(p, dict) and p.get("category") and p["category"] not in seen:
                seen[p["category"]] = {"id": str(p["category"]), "name": p.get("category_fa") or p["category"]}
        return list(seen.values())

    async def list_products(self, page: int = 1) -> list[ProviderProductData]:
        if page > 1:  # the Buyer API returns the whole catalogue in one response
            return []
        body = await self._request("GET", self.cfg.IRMARKET_PRODUCTS_ENDPOINT)
        items = body.get("products") if isinstance(body, dict) else None
        return [self._product(p) for p in (items or []) if isinstance(p, dict) and p.get("id") is not None and self.is_supported(p)]

    async def get_product(self, external_id: str) -> ProviderProductData:
        body = await self._request("GET", self.cfg.IRMARKET_PRODUCT_ENDPOINT.format(id=external_id))
        return self._product((body or {}).get("product") or {})

    async def get_rates(self) -> dict[str, Decimal]:
        if not self.cfg.IRMARKET_RATES_ENDPOINT:  # irMarket publishes no Toman rates
            return {}
        body = await self._request("GET", self.cfg.IRMARKET_RATES_ENDPOINT)
        out: dict[str, Decimal] = {}
        for k, v in (body.items() if isinstance(body, dict) else []):
            val = _dec(v)
            if val and val > 0:
                out[str(k).upper()] = val
        return out

    # ------------------------------------------------------------------ orders
    @staticmethod
    def purchase_body(external_product_id: str, quantity: int, reference: str, customer_input: dict | None) -> dict:
        body: dict[str, Any] = {"product_id": int(external_product_id), "quantity": int(quantity),
                                "idempotency_key": reference[:64]}
        extras: dict[str, str] = {}
        for key, val in (customer_input or {}).items():
            if val in (None, ""):
                continue
            k, v = str(key), str(val)
            if k.startswith("smm_"):
                extras[k] = v
            elif _EMAIL_KEYS.search(k):
                body["customer_email"] = v
            elif _PASSWORD_KEYS.search(k):
                body["customer_password"] = v
            elif _LINK_KEYS.search(k):
                body["link"] = v
            elif _COMMENT_KEYS.search(k):
                body["comments"] = v
        if extras:
            body["extras"] = extras
        return body

    def _order(self, d: Any) -> ProviderOrderResult:
        if not isinstance(d, dict):
            d = {}
        raw_status = str(d.get("status") or "processing").lower()
        status = STATUS_MAP.get(raw_status, "processing")
        lines = [str(a) for a in (d.get("accounts") or []) if a not in (None, "")]
        if d.get("phone"):
            lines.append(f"شماره: {d['phone']}")
        if d.get("sms_codes"):
            lines.append("کد پیامک: " + "، ".join(str(c) for c in d["sms_codes"]))
        error = None
        if status == "failed":
            error = "سفارش در آی‌آر مارکت " + ("لغو شد" if raw_status == "cancelled" else "ناموفق بود")
            if d.get("refunded"):
                error += " (مبلغ به کیف پول تأمین‌کننده برگشت)"
        raw = redact({k: v for k, v in d.items() if k not in ("accounts", "sms_codes")})  # credentials only in delivery_enc
        return ProviderOrderResult(
            external_order_id=str(d["order_id"]) if d.get("order_id") is not None else None,
            status=status,
            delivery="\n".join(lines) if lines and status == "completed" else None,
            error=error,
            raw=raw,
        )

    async def place_order(self, external_product_id: str, quantity: int, reference: str,
                          customer_input: dict | None = None) -> ProviderOrderResult:
        if not str(external_product_id).isdigit():
            raise ProviderRejected(f"شناسه محصول آی‌آر مارکت نامعتبر است: {external_product_id!r}")
        body = self.purchase_body(external_product_id, quantity, reference, customer_input)
        return self._order(await self._request("POST", self.cfg.IRMARKET_ORDER_ENDPOINT, json=body))

    async def get_order(self, external_order_id: str) -> ProviderOrderResult:
        return self._order(await self._request("GET", self.cfg.IRMARKET_ORDER_STATUS_ENDPOINT.format(id=external_order_id)))

    # find_order_by_reference is intentionally the base no-op: POST /purchase with the same idempotency_key
    # returns the original order instead of charging again, so a retry after an unknown outcome is safe.

    # ------------------------------------------------------------------ account
    async def get_balance(self) -> tuple[Decimal, str]:
        body = await self._request("GET", self.cfg.IRMARKET_WALLET_ENDPOINT)
        return _dec((body or {}).get("balance_usd")) or Decimal(0), "USD"

    async def account_info(self) -> dict:
        """Key prefix, discount, lanes, daily cap — non-secret, shown in the admin panel."""
        b = await self._request("GET", self.cfg.IRMARKET_ME_ENDPOINT)
        keep = ("key", "name", "discount_percent", "special_rate_products", "balance_usd", "webhook_url", "lanes",
                "daily_cap_usd", "spent_today_usd")
        return {k: b.get(k) for k in keep if isinstance(b, dict) and k in b}

    async def register_webhook(self, url: str) -> str:
        """Registers (or rotates) the callback URL; returns the signing secret, which irMarket shows only once."""
        b = await self._request("POST", self.cfg.IRMARKET_WEBHOOK_ENDPOINT, json={"url": url})
        secret = (b or {}).get("secret")
        if not secret:
            raise ProviderRejected("آی‌آر مارکت کلید امضای وبهوک را برنگرداند")
        return str(secret)

    async def remove_webhook(self) -> bool:
        b = await self._request("DELETE", self.cfg.IRMARKET_WEBHOOK_ENDPOINT)
        return bool((b or {}).get("removed"))
