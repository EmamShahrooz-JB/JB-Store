"""Supplier abstraction. New suppliers implement BaseProvider and register in registry.py —
the order engine never depends on a concrete supplier."""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from decimal import Decimal


class ProviderError(Exception):
    retryable = False

    def __init__(self, message: str, raw: dict | None = None):
        super().__init__(message)
        self.raw = raw or {}


class ProviderUnavailable(ProviderError):
    """Network failure, timeout, 5xx, 429 — safe to retry later."""
    retryable = True


class ProviderRejected(ProviderError):
    """Business rejection (out of stock, invalid product, insufficient supplier balance) — do not blindly retry."""
    retryable = False


class ProviderDisabled(ProviderUnavailable):
    retryable = True


@dataclass
class ProviderProductData:
    external_id: str
    title: str
    cost_price: Decimal | None
    currency: str
    in_stock: bool
    stock: int | None = None
    category_external_id: str | None = None
    raw: dict = field(default_factory=dict)


@dataclass
class ProviderOrderResult:
    external_order_id: str | None
    status: str  # pending|processing|completed|failed
    delivery: str | None = None
    error: str | None = None
    raw: dict = field(default_factory=dict)


class BaseProvider(ABC):
    code: str = "base"
    name: str = "Base"

    @property
    @abstractmethod
    def enabled(self) -> bool: ...

    @abstractmethod
    async def list_categories(self) -> list[dict]: ...

    @abstractmethod
    async def list_products(self, page: int = 1) -> list[ProviderProductData]: ...

    @abstractmethod
    async def get_product(self, external_id: str) -> ProviderProductData: ...

    async def get_stock(self, external_id: str) -> tuple[bool, int | None]:
        p = await self.get_product(external_id)
        return p.in_stock, p.stock

    @abstractmethod
    async def get_rates(self) -> dict[str, Decimal]: ...

    @abstractmethod
    async def place_order(self, external_product_id: str, quantity: int, reference: str,
                          customer_input: dict | None = None) -> ProviderOrderResult: ...

    @abstractmethod
    async def get_order(self, external_order_id: str) -> ProviderOrderResult: ...

    async def find_order_by_reference(self, reference: str) -> ProviderOrderResult | None:
        return None

    @abstractmethod
    async def get_balance(self) -> tuple[Decimal, str]: ...

    async def health(self) -> bool:
        await self.get_balance()
        return True
