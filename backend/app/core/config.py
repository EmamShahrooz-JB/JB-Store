"""Central configuration. Every secret comes from the environment — never hardcoded."""
from __future__ import annotations

import re

from functools import lru_cache
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_INSECURE = {"", "change-me", "changeme", "secret", "dev", "test"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- application ---
    APP_NAME: str = "JB-Store"
    APP_ENV: Literal["production", "staging", "development", "test"] = "production"
    APP_DEBUG: bool = False
    TIMEZONE: str = "Asia/Tehran"
    DOMAIN: str = "localhost"
    SITE_URL: str = "http://localhost:3000"
    API_PUBLIC_URL: str = ""  # used for gateway callback; defaults to SITE_URL
    CORS_ORIGINS: str = ""  # comma separated
    ADMIN_PATH: str = "manage"  # unguessable slug for admin UI (frontend); format checked below
    ADMIN_REQUIRE_MFA: bool = True

    # --- data stores ---
    DATABASE_URL: str = "postgresql+asyncpg://jbstore:jbstore@localhost:5432/jbstore"
    DB_POOL_SIZE: int = 10
    REDIS_URL: str = "redis://localhost:6379/0"

    # --- secrets ---
    SECRET_KEY: str = ""
    JWT_SECRET_KEY: str = ""  # used to sign short-lived tokens (link codes, downloads)
    DATA_ENCRYPTION_KEY: str = ""  # Fernet key for delivery data / TOTP secrets
    BOT_INTERNAL_TOKEN: str = ""  # shared secret between bots and API

    # --- sessions ---
    SESSION_TTL_HOURS: int = 24 * 14
    BOT_SESSION_TTL_HOURS: int = 24 * 30
    COOKIE_SECURE: bool = True

    # --- OTP / SMS ---
    OTP_TTL_SECONDS: int = 120
    OTP_MAX_ATTEMPTS: int = 5
    SMS_PROVIDER: str = ""  # "melipayamak" | "kavenegar" | empty (disabled)
    SMS_TIMEOUT_SECONDS: float = 10.0
    SMS_NOTIFICATIONS_ENABLED: bool = False  # opt-in: costs credit per message
    SMS_NOTIFY_EVENTS: str = "payment_success,order_delivered,order_failed,refund"
    # Kavenegar (verify/lookup)
    SMS_API_KEY: str = ""
    SMS_OTP_TEMPLATE: str = "jbstore-otp"
    # Melipayamak — https://www.melipayamak.com/api/
    MELIPAYAMAK_MODE: str = "rest"  # "rest" (rest.payamak-panel.com, username + panel APIKey) | "console" (token)
    MELIPAYAMAK_USERNAME: str = ""
    MELIPAYAMAK_API_KEY: str = ""  # panel APIKey (Developers > web service settings); replaces the panel password
    MELIPAYAMAK_CONSOLE_TOKEN: str = ""  # console.melipayamak.com API token (mode=console)
    MELIPAYAMAK_OTP_BODY_ID: str = ""  # approved shared-line pattern (bodyId) with ONE variable {0} for the code
    MELIPAYAMAK_NOTIFY_BODY_ID: str = ""  # optional pattern with {0}=title {1}=details for notifications
    MELIPAYAMAK_SENDER: str = ""  # dedicated line for free-text SMS (notifications fallback); optional
    MELIPAYAMAK_REST_URL: str = "https://rest.payamak-panel.com"
    MELIPAYAMAK_CONSOLE_URL: str = "https://console.melipayamak.com"

    # --- bots ---
    TG_BOT_TOKEN: str = ""
    TG_BOT_USERNAME: str = ""
    TG_API_BASE: str = "https://api.telegram.org"
    BALE_BOT_TOKEN: str = ""
    BALE_BOT_USERNAME: str = ""
    BALE_API_BASE: str = "https://tapi.bale.ai"

    # Messenger runtime (IDs are separate per platform; never grant web roles from these alone).
    TG_ADMIN_IDS: str = ""
    BALE_ADMIN_IDS: str = ""
    BOTS_ENABLED: bool = False
    BOT_API_URL: str = "http://127.0.0.1:8000"
    BOT_POLL_SECONDS: int = Field(default=20, ge=1, le=30)

    # --- payments ---
    ZARINPAL_MERCHANT_ID: str = ""
    ZARINPAL_SANDBOX: bool = False
    PAYMENT_EXPIRE_MINUTES: int = 20
    ORDER_EXPIRE_MINUTES: int = 30

    # --- providers ---
    # irMarket Buyer API — https://api.irmarket.store/buyer/docs
    IRMARKET_API_BASE_URL: str = "https://api.irmarket.store"
    IRMARKET_API_KEY: str = ""  # anb_… — empty = supplier disabled
    IRMARKET_API_KEY_HEADER: str = "X-API-Key"
    IRMARKET_API_KEY_SCHEME: str = ""
    IRMARKET_PRODUCTS_ENDPOINT: str = "/api/buyer/products"
    IRMARKET_PRODUCT_ENDPOINT: str = "/api/buyer/products/{id}"
    IRMARKET_ORDER_ENDPOINT: str = "/api/buyer/purchase"
    IRMARKET_ORDER_STATUS_ENDPOINT: str = "/api/buyer/orders/{id}"
    IRMARKET_WALLET_ENDPOINT: str = "/api/buyer/balance"
    IRMARKET_ME_ENDPOINT: str = "/api/buyer/me"
    IRMARKET_WEBHOOK_ENDPOINT: str = "/api/buyer/webhook"
    IRMARKET_RATES_ENDPOINT: str = ""  # irMarket publishes no Toman rates; set rates in the admin panel
    IRMARKET_WEBHOOK_SECRET: str = ""  # only if the webhook was registered outside the admin panel
    IRMARKET_TIMEOUT_SECONDS: float = 20.0

    # --- AI ---
    AI_PROVIDER: str = ""  # "openai" (OpenAI-compatible) or empty
    AI_API_KEY: str = ""
    AI_BASE_URL: str = "https://api.openai.com/v1"
    AI_MODEL: str = "gpt-4o-mini"

    # --- SMTP transport; credentials only from server environment -------------
    # Any authenticated submission endpoint works (relay, provider or a self-hosted MTA).
    # Plaintext SMTP is never allowed: either implicit TLS (SMTP_SECURE, 465) or STARTTLS.
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_SECURE: bool = False  # True = implicit TLS (usually 465); False = STARTTLS (587/2525).
    SMTP_USER: str = Field(default="", validation_alias=AliasChoices("SMTP_USER", "SMTP_USERNAME"))
    SMTP_PASS: SecretStr = Field(default="", validation_alias=AliasChoices("SMTP_PASS", "SMTP_PASSWORD"))
    SMTP_FROM: str = ""
    SMTP_STARTTLS: bool = True
    # Domains this deployment may send From, comma separated. Empty = the SMTP_USER's domain only
    # (previous behaviour, so existing installs keep working unchanged). Set it to the shop domain
    # (e.g. "shahroozjb.ir") to send from noreply@<domain> through a relay.
    SMTP_FROM_DOMAINS: str = ""
    # HELO/EHLO name. Keep it equal to the PTR record of the sending IP when running your own MTA.
    SMTP_HELO_HOSTNAME: str = ""
    # --- HTTP mail transport (for a mail host with no inbound SMTP port) ------
    # "smtp" talks SMTP directly; "http" POSTs the rendered message to a trusted
    # shim that hands it to a local MTA. Switching back is one variable.
    MAIL_TRANSPORT: Literal["smtp", "http"] = "smtp"
    MAIL_HTTP_URL: str = ""
    MAIL_HTTP_TOKEN: SecretStr = SecretStr("")
    MAIL_HTTP_FROM: str = ""  # From address the shim stamps on the message
    SMTP_HOURLY_LIMIT: int = Field(default=30, ge=1, le=500)
    SMTP_DAILY_LIMIT: int = Field(default=250, ge=1, le=500)

    # --- uploads / backup ---
    UPLOAD_DIR: str = "/data/uploads"
    MAX_UPLOAD_MB: int = 5
    BACKUP_STORAGE: str = ""
    BACKUP_ENCRYPTION_KEY: str = ""

    # --- misc ---
    RATE_LIMIT_ENABLED: bool = True
    TRUSTED_PROXY_COUNT: int = 1
    # Header set by the edge that ALWAYS overwrites what the client sent (e.g. "cf-connecting-ip" behind Cloudflare).
    # When set and present it is the only source of the client IP — X-Real-IP / X-Forwarded-For are ignored, so a
    # spoofed header can't dodge the per-IP rate limits. Empty = previous behaviour (X-Real-IP, then X-Forwarded-For).
    CLIENT_IP_HEADER: str = ""
    # OpenAPI/Swagger UI at /api/docs is a map of every endpoint; keep it off on public deployments.
    API_DOCS_ENABLED: bool = False
    # RFC 9116 security.txt. Comma-separated mailto:/https: URIs; empty = "<SITE_URL>/contact".
    SECURITY_CONTACT: str = ""
    WORKER_POLL_SECONDS: float = 2.0

    @field_validator("ADMIN_PATH", mode="after")
    @classmethod
    def _admin_path(cls, v: str) -> str:
        """Fail fast on an unset/malformed admin slug with an actionable message.

        An empty value used to surface as a raw pydantic `string_pattern_mismatch` that gave
        no clue which variable to fix; production additionally requires an unguessable slug
        in `_validate` below.
        """
        v = (v or "").strip()
        if not re.fullmatch(r"[A-Za-z0-9_-]{4,64}", v):
            raise ValueError(
                "ADMIN_PATH must be set to an unguessable slug of 4-64 characters (A-Za-z0-9_-) — "
                "generate one with: python3 -c \"import secrets; print('ops-' + secrets.token_urlsafe(12))\""
            )
        return v

    @field_validator("DATABASE_URL", mode="after")
    @classmethod
    def _asyncpg_url(cls, v: str) -> str:
        """Accept the plain libpq URLs managed hosts hand out (e.g. Altare's `postgresql://…?sslmode=require`).

        The app only ships the asyncpg driver, so the scheme is pinned to `postgresql+asyncpg://` and the libpq
        `sslmode` query parameter is renamed to asyncpg's `ssl`. URLs already in asyncpg form pass through unchanged.
        """
        v = (v or "").strip()
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                v = "postgresql+asyncpg://" + v[len(prefix):]
                break
        if v.startswith("postgresql+asyncpg://") and "?" in v:
            base, _, query = v.partition("?")
            params = [p for p in query.split("&") if p]
            renamed = ["ssl=" + p.split("=", 1)[1] if p.startswith("sslmode=") else p for p in params]
            v = base + "?" + "&".join(renamed)
        return v

    @field_validator("REDIS_URL", mode="after")
    @classmethod
    def _redis_tls_url(cls, v: str) -> str:
        """Managed Valkey/Redis (`rediss://`) uses a per-instance certificate that public CAs don't sign.

        Unless the URL already says how to check certificates, encrypt without verifying the chain — the same as
        `redis-cli --tls --insecure` / `sslmode=require` for Postgres.
        """
        v = (v or "").strip()
        if v.startswith("rediss://") and "ssl_cert_reqs=" not in v:
            v += ("&" if "?" in v else "?") + "ssl_cert_reqs=none"
        return v

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"

    @property
    def callback_base(self) -> str:
        return (self.API_PUBLIC_URL or self.SITE_URL).rstrip("/")

    @property
    def cors_origins(self) -> list[str]:
        items = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
        return items or [self.SITE_URL]

    # feature flags — a feature without credentials is disabled, never faked
    @property
    def zarinpal_enabled(self) -> bool:
        return bool(self.ZARINPAL_MERCHANT_ID) and not (self.is_production and self.ZARINPAL_SANDBOX)

    @property
    def irmarket_enabled(self) -> bool:
        return bool(self.IRMARKET_API_BASE_URL and self.IRMARKET_API_KEY)

    @property
    def sms_config_problems(self) -> list[str]:
        """Machine-readable reasons the configured SMS provider cannot send OTPs (empty = ready)."""
        prov = self.SMS_PROVIDER.strip().lower()
        if not prov:
            return ["provider_not_set"]
        if prov == "kavenegar":
            return [] if self.SMS_API_KEY else ["SMS_API_KEY"]
        if prov != "melipayamak":
            return ["unsupported_provider"]
        problems: list[str] = []
        mode = self.MELIPAYAMAK_MODE.strip().lower()
        if mode == "rest":
            if not self.MELIPAYAMAK_USERNAME.strip():
                problems.append("MELIPAYAMAK_USERNAME")
            if not self.MELIPAYAMAK_API_KEY.strip():
                problems.append("MELIPAYAMAK_API_KEY")
        elif mode == "console":
            if not re.fullmatch(r"[A-Za-z0-9_-]{16,128}", self.MELIPAYAMAK_CONSOLE_TOKEN.strip()):
                problems.append("MELIPAYAMAK_CONSOLE_TOKEN")
        else:
            problems.append("MELIPAYAMAK_MODE")
        if not _positive_int(self.MELIPAYAMAK_OTP_BODY_ID):
            problems.append("MELIPAYAMAK_OTP_BODY_ID")
        if self.MELIPAYAMAK_NOTIFY_BODY_ID.strip() and not _positive_int(self.MELIPAYAMAK_NOTIFY_BODY_ID):
            problems.append("MELIPAYAMAK_NOTIFY_BODY_ID")
        return problems

    @property
    def sms_enabled(self) -> bool:
        return not self.sms_config_problems

    @property
    def ai_enabled(self) -> bool:
        return bool(self.AI_PROVIDER and self.AI_API_KEY)

    @property
    def email_enabled(self) -> bool:
        from app.services.email_delivery import configured
        return configured()

    @model_validator(mode="after")
    def _validate(self) -> "Settings":
        if self.APP_ENV in ("production", "staging"):
            problems = []
            for name in ("SECRET_KEY", "JWT_SECRET_KEY", "DATA_ENCRYPTION_KEY", "BOT_INTERNAL_TOKEN"):
                val = getattr(self, name)
                if val.lower() in _INSECURE or len(val) < 32:
                    problems.append(name)
            if self.APP_DEBUG:
                problems.append("APP_DEBUG must be false")
            if len(self.ADMIN_PATH) < 12 or self.ADMIN_PATH.lower() in {"admin", "manage", "panel", "dashboard", "administrator"}:
                problems.append("ADMIN_PATH must be an unguessable slug of at least 12 characters")
            if not self.ADMIN_REQUIRE_MFA:
                problems.append("ADMIN_REQUIRE_MFA must be true")
            # A provider that is selected but half-configured must fail loudly, not silently drop OTPs.
            if self.SMS_PROVIDER.strip() and self.sms_config_problems:
                problems.append("SMS config incomplete: " + "/".join(self.sms_config_problems))
            for url_name in ("MELIPAYAMAK_REST_URL", "MELIPAYAMAK_CONSOLE_URL"):
                if not getattr(self, url_name).startswith("https://"):
                    problems.append(f"{url_name} must use https")
            if problems:
                raise ValueError("Insecure production configuration: " + ", ".join(problems))
        return self


def _positive_int(v: str) -> bool:
    v = (v or "").strip().translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))
    return v.isdigit() and int(v) > 0


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
