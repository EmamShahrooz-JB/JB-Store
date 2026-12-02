"""IRMarket supplier adapter.

All connection details come from env (IRMARKET_*). The endpoint paths and JSON field names are configurable /
parsed tolerantly because the adapter must be aligned with IRMarket's official API contract before going live.
The API key is only ever sent in the configured header and is never logged or returned to clients."""
from __future__ import annotations

import logging
from decimal import Decimal, InvalidOperation
from typing import Any

import httpx

from app.core.config import Settings, settings as default_settings
from app.core.logging import redact
from app.providers.base import (
    BaseProvider, ProviderDisabled, ProviderOrderResult, ProviderProductData, ProviderRejected, ProviderUnavailable,
)

logger = logging.getLogger("provider.irmarket")

STATUS_MAP = {
    "completed": "completed", "complete": "completed", "done": "completed", "delivered": "completed", "success": "completed",
    "successful": "completed", "finished": "completed",
    "pending": "pending", "queued": "pending", "waiting": "pending", "new": "pending",
    "processing": "processing", "in_progress": "processing", "inprogress": "processing", "submitted": "processing",
    "failed": "failed", "error": "failed", "canceled": "failed", "cancelled": "failed", "rejected": "failed", "refunded": "failed",
}


def _pick(d: dict, *keys, default=None):
    for k in keys:
        if isinstance(d, dict) and d.get(k) not in (None, ""):
            return d[k]
    return default


def _dec(v) -> Decimal | None:
    if v in (None, ""):
        return None
    try:
        return Decimal(str(v))
    except (InvalidOperation, ValueError):
        return None


def _unwrap(body: Any) -> Any:
    if isinstance(body, dict):
        for key in ("data", "result", "results", "items", "products", "categories", "order"):
            if key in body and body[key] is not None:
                return body[key]
    return body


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
        return {self.cfg.IRMARKET_API_KEY_HEADER or "Authorization": value, "Accept": "application/json"}

    async def _request(self, method: str, path: str, extra_headers: dict | None = None, **kwargs) -> Any:
        if not self.enabled:
            raise ProviderDisabled("IRMarket is not configured (IRMARKET_API_BASE_URL / IRMARKET_API_KEY)")
        url = self.cfg.IRMARKET_API_BASE_URL.rstrip("/") + "/" + path.lstrip("/")
        try:
            async with httpx.AsyncClient(timeout=self.cfg.IRMARKET_TIMEOUT_SECONDS, transport=self._transport) as client:
                resp = await client.request(method, url, headers={**self._headers(), **(extra_headers or {})}, **kwargs)
        except (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError) as exc:
            raise ProviderUnavailable(f"IRMarket connection error: {exc.__class__.__name__}") from exc
        try:
            body = resp.json()
        except ValueError:
            body = {"raw_text": resp.text[:500]}
        if resp.status_code >= 500 or resp.status_code in (408, 429):
            raise ProviderUnavailable(f"IRMarket HTTP {resp.status_code}", raw=redact(body) if isinstance(body, dict) else {})
        if resp.status_code >= 400:
            msg = _pick(body, "message", "error", "detail", default=f"HTTP {resp.status_code}") if isinstance(body, dict) else f"HTTP {resp.status_code}"
            raise ProviderRejected(f"IRMarket rejected request: {msg}", raw=redact(body) if isinstance(body, dict) else {})
        if isinstance(body, dict) and body.get("success") is False:
            raise ProviderRejected(f"IRMarket error: {_pick(body, 'message', 'error', default='unknown')}", raw=redact(body))
        return body

    def _product(self, d: dict) -> ProviderProductData:
        stock = _pick(d, "stock", "quantity", "inventory", "available_quantity")
        in_stock = _pick(d, "in_stock", "available", "is_available")
        if in_stock is None:
            in_stock = stock is None or (str(stock).isdigit() and int(stock) > 0)
        return ProviderProductData(
            external_id=str(_pick(d, "id", "product_id", "sku", "code")),
            title=str(_pick(d, "title", "name", "product_name", default="بدون عنوان"))[:255],
            cost_price=_dec(_pick(d, "price", "cost", "unit_price", "amount")),
            currency=str(_pick(d, "currency", default="USD")).upper(),
            in_stock=bool(in_stock),
            stock=int(stock) if str(stock).isdigit() else None,
            category_external_id=(str(_pick(d, "category_id", "category")) if _pick(d, "category_id", "category") is not None else None),
            raw=redact(d),
        )

    def _order(self, d: Any) -> ProviderOrderResult:
        d = _unwrap(d)
        if not isinstance(d, dict):
            d = {"value": d}
        raw_status = str(_pick(d, "status", "state", default="pending")).lower()
        delivery = _pick(d, "delivery", "codes", "code", "license", "licenses", "items", "account", "content", "data")
        if isinstance(delivery, (dict, list)):
            import json
            delivery = json.dumps(delivery, ensure_ascii=False)
        return ProviderOrderResult(
            external_order_id=str(_pick(d, "id", "order_id", "orderId")) if _pick(d, "id", "order_id", "orderId") is not None else None,
            status=STATUS_MAP.get(raw_status, "processing"),
            delivery=str(delivery) if delivery not in (None, "") else None,
            error=_pick(d, "error", "message", "reason") if STATUS_MAP.get(raw_status) == "failed" else None,
            raw=redact(d),
        )

    async def list_categories(self) -> list[dict]:
        data = _unwrap(await self._request("GET", self.cfg.IRMARKET_CATEGORIES_ENDPOINT))
        return [{"id": str(_pick(c, "id", "category_id")), "name": _pick(c, "name", "title")} for c in (data or []) if isinstance(c, dict)]

    async def list_products(self, page: int = 1) -> list[ProviderProductData]:
        data = _unwrap(await self._request("GET", self.cfg.IRMARKET_PRODUCTS_ENDPOINT, params={"page": page}))
        return [self._product(p) for p in (data or []) if isinstance(p, dict)]

    async def get_product(self, external_id: str) -> ProviderProductData:
        data = _unwrap(await self._request("GET", self.cfg.IRMARKET_PRODUCT_ENDPOINT.format(id=external_id)))
        return self._product(data if isinstance(data, dict) else {})

    async def get_rates(self) -> dict[str, Decimal]:
        data = _unwrap(await self._request("GET", self.cfg.IRMARKET_RATES_ENDPOINT))
        out: dict[str, Decimal] = {}
        if isinstance(data, dict):
            for k, v in data.items():
                val = _dec(v if not isinstance(v, dict) else _pick(v, "rate", "price", "value"))
                if val and val > 0:
                    out[k.upper()] = val
        elif isinstance(data, list):
            for r in data:
                cur, val = _pick(r, "currency", "code", "symbol"), _dec(_pick(r, "rate", "price", "value"))
                if cur and val and val > 0:
                    out[str(cur).upper()] = val
        return out

    async def place_order(self, external_product_id: str, quantity: int, reference: str,
                          customer_input: dict | None = None) -> ProviderOrderResult:
        payload = {"product_id": external_product_id, "quantity": quantity, "reference": reference,
                   "external_id": reference, "fields": customer_input or {}}
        body = await self._request("POST", self.cfg.IRMARKET_ORDER_ENDPOINT, json=payload,
                                   extra_headers={"Idempotency-Key": reference})
        return self._order(body)

    async def get_order(self, external_order_id: str) -> ProviderOrderResult:
        return self._order(await self._request("GET", self.cfg.IRMARKET_ORDER_STATUS_ENDPOINT.format(id=external_order_id)))

    async def find_order_by_reference(self, reference: str) -> ProviderOrderResult | None:
        try:
            body = await self._request("GET", self.cfg.IRMARKET_ORDER_ENDPOINT, params={"reference": reference})
        except ProviderRejected:
            return None
        data = _unwrap(body)
        if isinstance(data, list):
            data = next((o for o in data if str(_pick(o, "reference", "external_id")) == reference), None)
        if not data:
            return None
        return self._order(data)

    async def get_balance(self) -> tuple[Decimal, str]:
        data = _unwrap(await self._request("GET", self.cfg.IRMARKET_WALLET_ENDPOINT))
        if not isinstance(data, dict):
            data = {"balance": data}
        return _dec(_pick(data, "balance", "amount", "credit")) or Decimal(0), str(_pick(data, "currency", default="USD")).upper()
