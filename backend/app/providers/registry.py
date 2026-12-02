from __future__ import annotations

from app.providers.base import BaseProvider
from app.providers.irmarket import IRMarketProvider

_REGISTRY: dict[str, BaseProvider] = {}


def register(provider: BaseProvider) -> None:
    _REGISTRY[provider.code] = provider


def get_provider(code: str) -> BaseProvider | None:
    if not _REGISTRY:
        register(IRMarketProvider())
    return _REGISTRY.get(code)


def all_providers() -> list[BaseProvider]:
    get_provider("irmarket")
    return list(_REGISTRY.values())


def reset(providers: list[BaseProvider] | None = None) -> None:
    """Used by tests / runtime reconfiguration."""
    _REGISTRY.clear()
    for p in providers or []:
        register(p)
