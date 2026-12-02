"""Payment adapter contract. Add new gateways by implementing PaymentGateway and registering it."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from decimal import Decimal


class GatewayError(Exception):
    def __init__(self, message: str, raw: dict | None = None):
        super().__init__(message)
        self.raw = raw or {}


class GatewayUnavailable(GatewayError):
    """Network/5xx: outcome unknown — keep payment pending and reconcile later."""


@dataclass
class GatewayInit:
    authority: str
    redirect_url: str
    raw: dict = field(default_factory=dict)


@dataclass
class GatewayVerify:
    success: bool
    code: int | None
    ref_id: str | None = None
    card_pan: str | None = None
    already_verified: bool = False
    message: str | None = None
    raw: dict = field(default_factory=dict)


class PaymentGateway(ABC):
    code: str = "base"
    title: str = "Base"

    @property
    @abstractmethod
    def enabled(self) -> bool: ...

    @abstractmethod
    async def request(self, amount_toman: Decimal, description: str, callback_url: str,
                      mobile: str | None = None, order_ref: str | None = None) -> GatewayInit: ...

    @abstractmethod
    async def verify(self, authority: str, amount_toman: Decimal) -> GatewayVerify: ...
