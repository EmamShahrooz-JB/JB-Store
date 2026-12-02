from __future__ import annotations

from app.payments.base import PaymentGateway
from app.payments.zarinpal import ZarinpalGateway

_GATEWAYS: dict[str, PaymentGateway] = {}


def get_gateway(code: str) -> PaymentGateway | None:
    if not _GATEWAYS:
        _GATEWAYS["zarinpal"] = ZarinpalGateway()
    return _GATEWAYS.get(code)


def all_gateways() -> list[PaymentGateway]:
    get_gateway("zarinpal")
    return list(_GATEWAYS.values())


def reset(gateways: list[PaymentGateway] | None = None) -> None:
    _GATEWAYS.clear()
    for g in gateways or []:
        _GATEWAYS[g.code] = g
