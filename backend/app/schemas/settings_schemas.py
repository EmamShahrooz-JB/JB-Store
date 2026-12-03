"""Strict, typed validation for editable business settings (PUT /admin/settings/{key}).

Each model validates ranges and cross-field rules, then `normalize()` returns the JSON value that is
stored: decimals as plain strings (never floats / scientific notation), counts as ints, bools as bools —
exactly the shapes the services in app/services/* read.
"""
from __future__ import annotations

import re
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Pct = Annotated[Decimal, Field(ge=0, le=100, max_digits=9, decimal_places=4)]
Toman = Annotated[Decimal, Field(ge=0, le=Decimal("1e12"), decimal_places=0)]
_SAFE_LINK = re.compile(r"^(/(?!/)[^\s]*|https://[^\s]+)$")  # site-relative or https only (no javascript:, data:, //host)


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class PricingSettings(_Strict):
    default_profit_percent: Annotated[Decimal, Field(ge=0, le=1000, decimal_places=4)]
    global_fee_toman: Toman
    tax_percent: Pct
    rounding_step_toman: Annotated[Decimal, Field(ge=1, le=1_000_000, decimal_places=0)]


class Tier(_Strict):
    code: str = Field(pattern="^(normal|silver|gold|vip)$")
    name: str = Field(min_length=1, max_length=40)
    min_points: int = Field(ge=0, le=100_000_000)
    multiplier: Annotated[Decimal, Field(ge=1, le=10, decimal_places=2)]


class LoyaltySettings(_Strict):
    enabled: bool
    points_per_10000_toman: int = Field(ge=0, le=10_000)
    point_value_toman: Toman
    min_redeem_points: int = Field(ge=0, le=100_000_000)
    max_redeem_percent: Pct
    tiers: list[Tier] = Field(min_length=4, max_length=4)

    @model_validator(mode="after")
    def _tiers(self):
        codes = [t.code for t in self.tiers]
        if codes != ["normal", "silver", "gold", "vip"]:
            raise ValueError("ترتیب سطوح باید عادی، نقره‌ای، طلایی، VIP باشد.")
        if self.tiers[0].min_points != 0:
            raise ValueError("حداقل امتیاز سطح عادی باید صفر باشد.")
        pts = [t.min_points for t in self.tiers]
        if any(b <= a for a, b in zip(pts, pts[1:])):
            raise ValueError("حداقل امتیاز سطوح باید صعودی باشد.")
        return self


class OrdersSettings(_Strict):
    auto_refund_on_failure: bool
    max_fulfillment_attempts: int = Field(ge=1, le=20)
    refund_request_days: int = Field(default=7, ge=0, le=90)


class AffiliateSettings(_Strict):
    enabled: bool
    default_commission_percent: Annotated[Decimal, Field(ge=0, le=50, decimal_places=2)]
    min_payout_toman: Toman
    cookie_days: int = Field(ge=1, le=365)


class WalletSettings(_Strict):
    min_topup_toman: Annotated[Decimal, Field(ge=1000, le=Decimal("1e11"), decimal_places=0)]
    max_topup_toman: Annotated[Decimal, Field(ge=1000, le=Decimal("1e11"), decimal_places=0)]

    @model_validator(mode="after")
    def _range(self):
        if self.min_topup_toman > self.max_topup_toman:
            raise ValueError("حداقل شارژ نمی‌تواند از حداکثر شارژ بیشتر باشد.")
        return self


class Banner(_Strict):
    title: str = Field(min_length=1, max_length=120)
    subtitle: str | None = Field(default=None, max_length=300)
    link: str | None = Field(default=None, max_length=500)
    image_url: str | None = Field(default=None, max_length=500)

    @field_validator("link", "image_url")
    @classmethod
    def _safe(cls, v: str | None) -> str | None:
        if v in (None, ""):
            return None
        if not _SAFE_LINK.match(v):
            raise ValueError("لینک باید با / یا https:// شروع شود.")
        return v


class Contact(_Strict):
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=120, pattern=r"^$|^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$")
    telegram: str | None = Field(default=None, max_length=64, pattern=r"^$|^@?[A-Za-z0-9_]{3,64}$")
    bale: str | None = Field(default=None, max_length=64, pattern=r"^$|^@?[A-Za-z0-9_]{3,64}$")
    hours: str | None = Field(default=None, max_length=200)
    address: str | None = Field(default=None, max_length=500)


class Page(_Strict):
    title: str = Field(min_length=1, max_length=120)
    body: str = Field(max_length=50_000)


_TRUST_HOSTS = ("https://trustseal.enamad.ir/", "https://logo.samandehi.ir/", "https://www.zarinpal.com/", "https://www.zarinpal.com/trustPage/")


class Trust(_Strict):
    """Official trust badges. Only the issuers' own URLs are accepted (no arbitrary HTML/script)."""
    enamad_link: str | None = Field(default=None, max_length=500)
    enamad_image: str | None = Field(default=None, max_length=500)
    samandehi_link: str | None = Field(default=None, max_length=500)
    samandehi_image: str | None = Field(default=None, max_length=500)
    zarinpal_link: str | None = Field(default=None, max_length=500)
    business_name: str | None = Field(default=None, max_length=160)
    registration_no: str | None = Field(default=None, max_length=60)

    @field_validator("enamad_link", "enamad_image", "samandehi_link", "samandehi_image", "zarinpal_link")
    @classmethod
    def _issuer(cls, v: str | None) -> str | None:
        if v in (None, ""):
            return None
        if not v.startswith(_TRUST_HOSTS):
            raise ValueError("فقط نشانی رسمی صادرکنندهٔ نماد (enamad.ir، samandehi.ir یا zarinpal.com) پذیرفته می‌شود.")
        return v


class SiteSettings(_Strict):
    mode: str = Field(default="open", pattern="^(open|maintenance|closed)$")
    message: str | None = Field(default=None, max_length=500)
    until: str | None = Field(default=None, max_length=40, pattern=r"^$|^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}")


_NAV_HREF = r"^(/([^/\s][^\s]{0,198})?|https://[^\s]{1,300})$"  # site path (not //host) or https


class NavLink(_Strict):
    label: str = Field(min_length=1, max_length=40)
    href: str = Field(pattern=_NAV_HREF)
    highlight: bool = False


class FooterColumn(_Strict):
    title: str = Field(min_length=1, max_length=40)
    links: list[NavLink] = Field(default_factory=list, max_length=12)


class NavigationSettings(_Strict):
    header_links: list[NavLink] = Field(default_factory=list, max_length=8)
    footer_columns: list[FooterColumn] = Field(default_factory=list, max_length=5)
    footer_tagline: str = Field(default="", max_length=300)


class StoreSettings(BaseModel):
    model_config = ConfigDict(extra="allow")  # forward-compatible sub-keys, but known ones are strict
    banners: list[Banner] = Field(default_factory=list, max_length=12)
    contact: Contact = Field(default_factory=Contact)
    pages: dict[Annotated[str, Field(pattern=r"^[a-z0-9-]{1,40}$")], Page | str] = Field(default_factory=dict, max_length=30)
    trust: Trust = Field(default_factory=Trust)

    @field_validator("pages")
    @classmethod
    def _page_len(cls, v: dict):
        for k, p in v.items():
            if isinstance(p, str) and len(p) > 50_000:
                raise ValueError(f"صفحه {k} بیش از حد طولانی است.")
        return v


MODELS: dict[str, type[BaseModel]] = {
    "pricing": PricingSettings, "loyalty": LoyaltySettings, "orders": OrdersSettings,
    "affiliate": AffiliateSettings, "wallet": WalletSettings, "store": StoreSettings, "site": SiteSettings,
    "navigation": NavigationSettings,
}


def _plain(v):
    if isinstance(v, Decimal):
        return format(v.normalize(), "f") if v != v.to_integral_value() else str(int(v))
    if isinstance(v, dict):
        return {k: _plain(x) for k, x in v.items() if x is not None}
    if isinstance(v, list):
        return [_plain(x) for x in v]
    return v


def normalize(key: str, value: dict) -> dict:
    """Validate (raises pydantic.ValidationError) and return the canonical stored value."""
    model = MODELS[key].model_validate(value)
    return _plain(model.model_dump(mode="python"))
