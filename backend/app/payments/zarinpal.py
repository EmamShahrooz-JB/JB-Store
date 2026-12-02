"""Zarinpal REST v4 adapter. Amounts are sent in Rial (Toman * 10)."""
from __future__ import annotations

from decimal import Decimal

import httpx

from app.core.config import Settings, settings as default_settings
from app.core.logging import redact
from app.core.money import toman_to_rial
from app.payments.base import GatewayError, GatewayInit, GatewayUnavailable, GatewayVerify, PaymentGateway

ERRORS = {
    -9: "خطای اعتبارسنجی اطلاعات ارسالی", -10: "IP یا مرچنت کد پذیرنده صحیح نیست", -11: "مرچنت کد فعال نیست",
    -12: "تلاش بیش از حد در یک بازه زمانی کوتاه", -15: "درگاه پذیرنده تعلیق شده است", -16: "سطح تأیید پذیرنده پایین است",
    -50: "مبلغ پرداخت‌شده با مبلغ وریفای متفاوت است", -51: "پرداخت ناموفق", -52: "خطای غیرمنتظره",
    -53: "اتوریتی برای این مرچنت کد نیست", -54: "اتوریتی نامعتبر است",
}


class ZarinpalGateway(PaymentGateway):
    code = "zarinpal"
    title = "زرین‌پال"

    def __init__(self, cfg: Settings | None = None, transport: httpx.AsyncBaseTransport | None = None):
        self.cfg = cfg or default_settings
        self._transport = transport

    @property
    def enabled(self) -> bool:
        return self.cfg.zarinpal_enabled

    @property
    def _host(self) -> str:
        return "https://sandbox.zarinpal.com" if self.cfg.ZARINPAL_SANDBOX else "https://api.zarinpal.com"

    @property
    def _startpay(self) -> str:
        return "https://sandbox.zarinpal.com/pg/StartPay/" if self.cfg.ZARINPAL_SANDBOX else "https://www.zarinpal.com/pg/StartPay/"

    async def _post(self, path: str, payload: dict) -> dict:
        try:
            async with httpx.AsyncClient(timeout=20, transport=self._transport) as client:
                resp = await client.post(self._host + path, json=payload, headers={"Accept": "application/json"})
        except (httpx.TimeoutException, httpx.NetworkError, httpx.RemoteProtocolError) as exc:
            raise GatewayUnavailable(f"zarinpal unreachable: {exc.__class__.__name__}") from exc
        if resp.status_code >= 500:
            raise GatewayUnavailable(f"zarinpal HTTP {resp.status_code}")
        try:
            return resp.json()
        except ValueError as exc:
            raise GatewayUnavailable("zarinpal returned invalid JSON") from exc

    @staticmethod
    def _code(body: dict) -> tuple[int | None, dict]:
        data = body.get("data") if isinstance(body.get("data"), dict) else {}
        if data.get("code") is not None:
            return int(data["code"]), data
        errors = body.get("errors")
        if isinstance(errors, dict) and errors.get("code") is not None:
            return int(errors["code"]), errors
        return None, data

    async def request(self, amount_toman: Decimal, description: str, callback_url: str,
                      mobile: str | None = None, order_ref: str | None = None) -> GatewayInit:
        payload = {"merchant_id": self.cfg.ZARINPAL_MERCHANT_ID, "amount": toman_to_rial(amount_toman),
                   "currency": "IRR", "description": description[:250], "callback_url": callback_url,
                   "metadata": {k: v for k, v in {"mobile": mobile, "order_id": order_ref}.items() if v}}
        body = await self._post("/pg/v4/payment/request.json", payload)
        code, data = self._code(body)
        if code == 100 and data.get("authority"):
            authority = data["authority"]
            return GatewayInit(authority=authority, redirect_url=f"{self._startpay}{authority}", raw=redact(body))
        raise GatewayError(ERRORS.get(code or 0, f"خطای درگاه ({code})"), raw=redact(body))

    async def verify(self, authority: str, amount_toman: Decimal) -> GatewayVerify:
        payload = {"merchant_id": self.cfg.ZARINPAL_MERCHANT_ID, "amount": toman_to_rial(amount_toman), "authority": authority}
        body = await self._post("/pg/v4/payment/verify.json", payload)
        code, data = self._code(body)
        if code in (100, 101):
            return GatewayVerify(success=True, code=code, ref_id=str(data.get("ref_id")) if data.get("ref_id") else None,
                                 card_pan=data.get("card_pan"), already_verified=code == 101, raw=redact(body))
        return GatewayVerify(success=False, code=code, message=ERRORS.get(code or 0, "پرداخت تأیید نشد"), raw=redact(body))
